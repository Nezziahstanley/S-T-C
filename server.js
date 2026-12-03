import express from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { db } from "./database.js";
import { authDatabasePool } from "./auth.js";
import { auth } from "./auth.js";
import { toNodeHandler, fromNodeHeaders } from "better-auth/node";
import path from "node:path";
import { fileURLToPath } from "node:url";
import crypto from "node:crypto";

const app = express();
app.set("trust proxy", 1);
const PORT = Number(process.env.PORT || 3000);
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(ROOT, "public");
const apiLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 120, standardHeaders: "draft-8", legacyHeaders: false });
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 8, standardHeaders: "draft-8", legacyHeaders: false });
const enquiryLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: "draft-8", legacyHeaders: false });

const {
  STC_ADMIN_EMAIL,
  STC_PUBLIC_URL,
  PAYSTACK_SECRET_KEY
} = process.env;

app.disable("x-powered-by");
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      fontSrc: ["'self'", "https://fonts.gstatic.com", "data:"],
      imgSrc: ["'self'", "data:", "https:", "blob:"],
      connectSrc: ["'self'", "https://api.paystack.co"],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"],
      upgradeInsecureRequests: []
    }
  },
  crossOriginEmbedderPolicy: false
}));
app.use("/api/better-auth", authLimiter);
app.all("/api/better-auth/*splat", toNodeHandler(auth));
app.use(express.json({ limit: "12mb", verify: (req, _res, buffer) => { if (req.originalUrl === "/api/paystack/webhook") req.rawBody = Buffer.from(buffer); } }));
app.use(express.urlencoded({ extended: false, limit: "30kb" }));

app.use("/api", apiLimiter);
app.use(express.static(PUBLIC_DIR, { extensions: ["html"] }));

const clean = value => typeof value === "string" ? value.trim() : "";
const validEmail = value => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
const adminEmail = clean(STC_ADMIN_EMAIL).toLowerCase();

const escapeEmailHtml = value => String(value ?? "").replace(/[&<>"']/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[char]));
async function sendStcEmail({ to, subject, text, replyTo }) {
  if (!process.env.RESEND_API_KEY) return { sent: false, reason: "email_not_configured" };
  const from = clean(process.env.STC_EMAIL_FROM) || "Stanley Tech Connect <onboarding@resend.dev>";
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + process.env.RESEND_API_KEY,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      from, to: [to], subject, text,
      ...(replyTo ? { reply_to: replyTo } : {})
    })
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error("Resend email failed (" + response.status + "): " + (result.message || result.name || "Unknown provider error"));
  return { sent: true, id: result.id || null };
}


async function verifiedUser(req) {
  try {
    const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
    if (session?.user) return session.user;
  } catch (error) {
    console.error("Better Auth session lookup failed:", error.message);
  }
  return null;
}

async function requireUser(req, res, next) {
  const user = await verifiedUser(req);
  if (!user) return res.status(401).json({ error: "Please sign in to continue." });
  try {
    const control = await authDatabasePool.query("SELECT status FROM public.stc_account_controls WHERE user_id=$1::text",[user.id]);
    const status = control.rows[0]?.status || "active";
    if (status !== "active") return res.status(403).json({error:status === "locked" ? "This STC account is locked. Contact an administrator." : "This STC account is suspended. Contact an administrator.",account_status:status});
  } catch (error) { return sendError(res,error,500); }
  req.user = user;
  next();
}

async function resolveAccountRole(user) {
  const email = clean(user.email).toLowerCase();
  if (adminEmail && email === adminEmail) return "super_admin";
  const [{ data: staff }, { data: profile }] = await Promise.all([
    db.from("stc_staff_roles").select("role,is_active").eq("user_id", user.id).maybeSingle(),
    db.from("stc_profiles").select("account_type").eq("user_id", user.id).maybeSingle()
  ]);
  if (staff?.is_active) return staff.role;
  return profile?.account_type === "student" ? "student" : "client";
}

async function requireStaff(req, res, next) {
  const user = await verifiedUser(req);
  if (!user) return res.status(401).json({ error: "Please sign in to continue." });
  try {
    const control = await authDatabasePool.query("SELECT status FROM public.stc_account_controls WHERE user_id=$1::text",[user.id]);
    if ((control.rows[0]?.status || "active") !== "active") return res.status(403).json({error:"This STC account is not active."});
  } catch (error) { return sendError(res,error,500); }
  const email = clean(user.email).toLowerCase();
  if (adminEmail && email === adminEmail) {
    req.user = user;
    req.staffRole = "super_admin";
    return next();
  }
  const { data, error } = await db.from("stc_staff_roles")
    .select("role,is_active").eq("user_id", user.id).maybeSingle();
  if (error || !data?.is_active) return res.status(403).json({ error: "Staff access is required." });
  req.user = user;
  req.staffRole = data.role;
  next();
}

const permissionResources = ["profiles","students","clients","enrollments","certificates","awards","enquiries","projects","quotes","invoices","payments","tickets","services","posts","portfolio","media"];
const permissionCapabilities = {
  profiles:{create:true,read:true,update:true,delete:true},students:{create:true,read:true,update:true,delete:true},clients:{create:true,read:true,update:true,delete:true},
  enrollments:{create:true,read:true,update:true,delete:true},
  certificates:{read:true,update:true,delete:true},awards:{read:true,update:true,delete:true},
  enquiries:{read:true,update:true},
  projects:{create:true,read:true,update:true,delete:true},
  quotes:{create:true,read:true,update:true,delete:true},
  invoices:{create:true,read:true,update:true,delete:true},
  payments:{read:true,update:true},
  tickets:{create:true,read:true,update:true,delete:true},
  services:{create:true,read:true,update:true,delete:true},
  posts:{create:true,read:true,update:true,delete:true},
  portfolio:{create:true,read:true,update:true,delete:true},
  media:{create:true,read:true,update:true,delete:true}

};

async function ensureSupportTicketSchema() {
  await authDatabasePool.query(`
    ALTER TABLE public.stc_tickets ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'general';
    ALTER TABLE public.stc_tickets ADD COLUMN IF NOT EXISTS assigned_to TEXT;
    ALTER TABLE public.stc_tickets ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
    ALTER TABLE public.stc_tickets ADD COLUMN IF NOT EXISTS closed_at TIMESTAMPTZ;
    ALTER TABLE public.stc_messages ADD COLUMN IF NOT EXISTS is_internal BOOLEAN NOT NULL DEFAULT FALSE;
    CREATE INDEX IF NOT EXISTS stc_tickets_status_priority_idx ON public.stc_tickets(status,priority,created_at DESC);
    CREATE INDEX IF NOT EXISTS stc_tickets_assigned_to_idx ON public.stc_tickets(assigned_to);
    CREATE INDEX IF NOT EXISTS stc_messages_ticket_created_idx ON public.stc_messages(ticket_id,created_at);
  `);
}

async function ensureStaffPermissionSchema() {
  await authDatabasePool.query(`
    CREATE TABLE IF NOT EXISTS public.stc_staff_role_definitions (
      role_key TEXT NOT NULL,
      label TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      is_system BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS stc_staff_role_definitions_role_key_uidx
      ON public.stc_staff_role_definitions(role_key);
    CREATE TABLE IF NOT EXISTS public.stc_role_permissions (
      role_key TEXT NOT NULL,
      resource_key TEXT NOT NULL,
      can_create BOOLEAN NOT NULL DEFAULT FALSE,
      can_read BOOLEAN NOT NULL DEFAULT FALSE,
      can_update BOOLEAN NOT NULL DEFAULT FALSE,
      can_delete BOOLEAN NOT NULL DEFAULT FALSE,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS stc_role_permissions_role_resource_uidx
      ON public.stc_role_permissions(role_key, resource_key);
  `);

  const roles = [
    ["manager","Operations Manager","Manages day-to-day STC operations.",true],
    ["project_manager","Project Manager","Manages projects and related customer requests.",true],
    ["finance","Finance Officer","Manages quotes, invoices and payment verification.",true],
    ["support","Customer Support","Handles enquiries and support tickets.",true],
    ["content_editor","Content Editor","Manages website content and media.",true]
  ];
  for (const [role_key,label,description,is_system] of roles) {
    await authDatabasePool.query(
      "INSERT INTO public.stc_staff_role_definitions (role_key,label,description,is_system) VALUES ($1,$2,$3,$4) ON CONFLICT (role_key) DO NOTHING",
      [role_key,label,description,is_system]
    );
  }

  const access = {
    manager: new Set(permissionResources),
    project_manager: new Set(["enquiries","projects","tickets"]),
    finance: new Set(["quotes","invoices","payments"]),
    support: new Set(["enquiries","tickets"]),
    content_editor: new Set(["services","posts","portfolio","media"])
  };
  const rows = [];
  for (const [roleKey,resources] of Object.entries(access)) {
    for (const resource of resources) {
      const supported = permissionCapabilities[resource] || {};
      const canCreate = Boolean(supported.create && (
        roleKey === "manager" || roleKey === "project_manager" && ["projects","tickets"].includes(resource) ||
        roleKey === "support" && resource === "tickets" || roleKey === "finance" && ["quotes","invoices"].includes(resource) ||
        roleKey === "content_editor"
      ));
      const canRead = Boolean(supported.read);
      const canUpdate = Boolean(supported.update && (
        roleKey === "manager" || roleKey === "project_manager" ||
        roleKey === "support" || roleKey === "finance" && resource === "payments" ||
        roleKey === "content_editor"
      ));
      const canDelete = Boolean(supported.delete && (
        roleKey === "manager" || roleKey === "content_editor"
      ));
      rows.push([roleKey,resource,canCreate,canRead,canUpdate,canDelete]);
    }
  }
  await authDatabasePool.query("UPDATE public.stc_role_permissions SET can_create=TRUE, can_read=TRUE, can_update=TRUE, can_delete=TRUE, updated_at=NOW() WHERE role_key='manager' AND resource_key IN ('profiles','students')");
  await authDatabasePool.query("UPDATE public.stc_role_permissions SET can_create=TRUE, updated_at=NOW() WHERE role_key='manager' AND resource_key='enrollments'");
  if (rows.length) {
    const values = [];
    const params = [];
    for (const row of rows) {
      const slots = row.map(value => { params.push(value); return "$" + params.length; });
      values.push("(" + slots.join(",") + ")");
    }
    await authDatabasePool.query(
      "INSERT INTO public.stc_role_permissions (role_key,resource_key,can_create,can_read,can_update,can_delete) VALUES " +
      values.join(",") + " ON CONFLICT (role_key,resource_key) DO NOTHING",
      params
    );
  }
}

async function staffCan(req, resource, action = "read") {
  if (req.staffRole === "super_admin") return true;
  if (!["create", "read", "update", "delete"].includes(action)) return false;
  const { data, error } = await db.from("stc_role_permissions")
    .select("can_create,can_read,can_update,can_delete")
    .eq("role_key", req.staffRole).eq("resource_key", resource).maybeSingle();
  if (error) {
    console.error("Staff permission lookup failed:", error.message);
    return false;
  }
  return Boolean(data?.["can_" + action]);
}

function sendError(res, error, status = 400) {
  console.error("STC_API_ERROR", JSON.stringify({ status, type:typeof error, constructor:error?.constructor?.name || null, text:String(error), ownKeys:error ? Object.getOwnPropertyNames(Object(error)).reduce((out,key)=>{try{out[key]=String(error[key]).slice(0,1200)}catch{out[key]="[unreadable]"}return out;},{}):null }));
  return res.status(status).json({ error: error?.message || "Something went wrong." });
}

async function audit(user, action, entity, entityId, details = {}) {
  const { error } = await db.from("stc_audit_logs").insert({
    actor: user.id, action, entity, entity_id: entityId ? String(entityId) : null, details
  });
  if (error) console.error("Audit log failed:", error.message);
}
async function syncInvoicePaymentStatus(invoiceId, clientUserId) {
  if (!invoiceId) return null;
  let invoiceQuery=db.from("stc_invoices").select("id,amount,due_date").eq("id",invoiceId);
  if(clientUserId) invoiceQuery=invoiceQuery.eq("client_user_id",clientUserId);
  const {data:invoice,error:invoiceError}=await invoiceQuery.maybeSingle();
  if(invoiceError) throw invoiceError;
  if(!invoice) return null;
  const {data:payments,error:paymentsError}=await db.from("stc_payments").select("amount").eq("invoice_id",invoiceId).eq("status","success");
  if(paymentsError) throw paymentsError;
  const paid=(payments||[]).reduce((sum,item)=>sum+Number(item.amount||0),0);
  const total=Number(invoice.amount||0);
  const status=paid+0.005>=total?"paid":paid>0?"partially_paid":invoice.due_date&&invoice.due_date<new Date().toISOString().slice(0,10)?"overdue":"pending";
  const {error:updateError}=await db.from("stc_invoices").update({status}).eq("id",invoiceId);
  if(updateError) throw updateError;
  return {status,paid,balance:Math.max(0,total-paid)};
}

app.get("/api/health", (_req, res) => res.json({
  ok: true, service: "Stanley Tech Connect", version: "2.0.0"
}));

app.post("/api/paystack/webhook", async (req, res) => {
  if (!PAYSTACK_SECRET_KEY) return res.sendStatus(503);
  const signature = req.headers["x-paystack-signature"];
  if (typeof signature !== "string" || !req.rawBody) return res.sendStatus(401);
  const expected = crypto.createHmac("sha512", PAYSTACK_SECRET_KEY).update(req.rawBody).digest("hex");
  const supplied = Buffer.from(signature, "utf8");
  const expectedBytes = Buffer.from(expected, "utf8");
  if (supplied.length !== expectedBytes.length || !crypto.timingSafeEqual(supplied, expectedBytes)) return res.sendStatus(401);

  const event = req.body;
  if (event?.event !== "charge.success" || !event?.data?.reference) return res.sendStatus(200);
  const reference = clean(event.data.reference);
  const { data: payment, error: lookupError } = await db.from("stc_payments")
    .select("*").eq("reference", reference).maybeSingle();
  if (lookupError) return res.sendStatus(500);
  if (!payment || payment.status === "success") return res.sendStatus(200);

  const expectedAmount = Math.round(Number(payment.amount) * 100);
  if (event.data.status !== "success" || event.data.amount !== expectedAmount ||
      event.data.currency !== payment.currency || event.data.reference !== reference) return res.sendStatus(200);

  const verifiedAt = new Date().toISOString();
  const { error: paymentError } = await db.from("stc_payments").update({
    status: "success", verified_by: "paystack_webhook", verified_at: verifiedAt,
    gateway_reference: reference
  }).eq("id", payment.id).neq("status", "success");
  if (paymentError) return res.sendStatus(500);

  if (payment.invoice_id) {
    try { await syncInvoicePaymentStatus(payment.invoice_id,payment.client_user_id); }
    catch(invoiceError){ console.error("Invoice payment status sync failed:",invoiceError.message); return res.sendStatus(500); }
  }
  if (payment.client_user_id) {
    const { error: noticeError } = await db.from("stc_notifications").insert({
      user_id: payment.client_user_id,
      title: "Payment confirmed",
      body: "Your payment " + reference + " has been confirmed."
    });
    if (noticeError) console.error("Payment notification failed:", noticeError.message);
  }
  return res.sendStatus(200);
});

// Public website content
app.get("/api/public/services", async (_req, res) => {
  const { data, error } = await db.from("stc_services")
    .select("id,slug,name,summary,description").eq("active", true).order("sort_order");
  if (error) return sendError(res, error, 500);
  res.json({ services: data || [] });
});
app.get("/api/public/portfolio", async (_req, res) => {
  const { data, error } = await db.from("stc_portfolio")
    .select("id,title,slug,category,summary,details,url,featured").order("featured", { ascending: false });
  if (error) return sendError(res, error, 500);
  res.json({ portfolio: data || [] });
});
app.get("/api/public/posts", async (_req, res) => {
  const { data, error } = await db.from("stc_posts")
    .select("id,title,slug,excerpt,body,published_at").eq("status", "published")
    .order("published_at", { ascending: false });
  if (error) return sendError(res, error, 500);
  res.json({ posts: data || [] });
});
app.get("/api/public/graduates", async (_req, res) => {
  const { data, error } = await db.from("stc_media").select("id,title,description,storage_key,created_at").eq("category", "Graduating Students").eq("is_published", true).order("created_at", { ascending: false }).limit(60);
  if (error) return sendError(res, error, 500);
  res.json({ photos: (data || []).map(item => ({ ...item, url: db.storage.from("stc-media").getPublicUrl(item.storage_key).data.publicUrl })) });
});
app.get("/api/public/media", async (_req, res) => {
  const { data, error } = await db.from("stc_media")
    .select("id,title,description,category,media_type,storage_key,is_featured")
    .eq("is_published", true).order("is_featured", { ascending: false });
  if (error) return sendError(res, error, 500);
  const media = (data || []).map(item => ({
    ...item, url: db.storage.from("stc-media").getPublicUrl(item.storage_key).data.publicUrl
  }));
  res.json({ media });
});

// Public enquiries
app.post("/api/enquiries", enquiryLimiter, async (req, res) => {
  const name = clean(req.body?.name);
  const email = clean(req.body?.email).toLowerCase();
  const phone = clean(req.body?.phone);
  const service = clean(req.body?.service);
  const subject = clean(req.body?.subject);
  const message = clean(req.body?.message);
  if (!name || !validEmail(email) || !service || !message) {
    return res.status(400).json({ error: "Enter your name, valid email, service and message." });
  }
  if (name.length > 120 || email.length > 254 || phone.length > 40 ||
      service.length > 120 || subject.length > 180 || message.length > 4000) {
    return res.status(400).json({ error: "One or more fields are too long." });
  }
  const { data, error } = await db.from("stc_enquiries").insert({
    name, email, phone: phone || null, service, subject: subject || service, message
  }).select("id").single();
  if (error) return sendError(res, error, 500);
  const notificationText = [
    "New STC website enquiry",
    "",
    "Reference: " + data.id,
    "Name: " + name,
    "Email: " + email,
    "Phone: " + (phone || "Not provided"),
    "Service: " + service,
    "Subject: " + (subject || service),
    "",
    "Message:",
    message
  ].join("\\n");
  try {
    await sendStcEmail({
      to: adminEmail || "stanleytechconnect@gmail.com",
      subject: "New STC enquiry: " + (subject || service),
      text: notificationText,
      replyTo: email
    });
  } catch (emailError) {
    console.error("STC enquiry notification email failed:", emailError.message);
  }
  // Applicant acknowledgements require a verified sending domain configured as STC_EMAIL_FROM.
  if (clean(process.env.STC_EMAIL_FROM) && !clean(process.env.STC_EMAIL_FROM).includes("@resend.dev")) {
    try {
      await sendStcEmail({
        to: email,
        subject: "We received your enquiry - Stanley Tech Connect",
        text: "Hello " + name + ",\\n\\nThank you for contacting Stanley Tech Connect. We have received your enquiry about " + service + " and our team will get back to you.\\n\\nYour reference: " + data.id + "\\n\\nStanley Tech Connect"
      });
    } catch (emailError) {
      console.error("STC applicant acknowledgement email failed:", emailError.message);
    }
  }
  res.status(201).json({
    message: "Your enquiry has reached Stanley Tech Connect. We'll be in touch.",
    reference: data.id
  });
});

app.get("/api/admin/me/profile", requireStaff, async (req,res) => {
  if (req.staffRole !== "super_admin") return res.status(403).json({error:"Only the Super Admin can manage this profile."});
  try {
    const result = await authDatabasePool.query('SELECT u.id,u.name,u.email,u.image,p.phone,p.company,p.full_name FROM auth."user" u LEFT JOIN public.stc_profiles p ON p.user_id=u.id WHERE u.id=$1 LIMIT 1',[req.user.id]);
    if (!result.rowCount) return res.status(404).json({error:"Administrator account not found."});
    const row=result.rows[0];
    res.json({profile:{id:row.id,name:row.full_name||row.name||"",email:row.email,image:row.image||"",phone:row.phone||"",company:row.company||""}});
  } catch(error){return sendError(res,error,500);}
});
app.patch("/api/admin/me/profile", requireStaff, async (req,res) => {
  if (req.staffRole !== "super_admin") return res.status(403).json({error:"Only the Super Admin can manage this profile."});
  const name=clean(req.body?.name), phone=clean(req.body?.phone), company=clean(req.body?.company);
  if(!name||name.length>120||phone.length>40||company.length>160) return res.status(400).json({error:"Enter a valid name, phone number and organisation."});
  try {
    await authDatabasePool.query('UPDATE auth."user" SET name=$1,"updatedAt"=NOW() WHERE id=$2',[name,req.user.id]);
    await authDatabasePool.query("INSERT INTO public.stc_profiles (user_id,full_name,phone,company) VALUES ($1,$2,$3,$4) ON CONFLICT (user_id) DO UPDATE SET full_name=EXCLUDED.full_name,phone=EXCLUDED.phone,company=EXCLUDED.company,updated_at=NOW()",[req.user.id,name,phone||null,company||null]);
    await audit(req.user,"update_own_admin_profile","profiles",req.user.id,{fields:["name","phone","company"]});
    res.json({message:"Administrator profile updated.",name});
  } catch(error){return sendError(res,error,500);}
});
app.post("/api/admin/me/avatar", requireStaff, async (req,res) => {
  if (req.staffRole !== "super_admin") return res.status(403).json({error:"Only the Super Admin can update this profile image."});
  const mime=clean(req.body?.mimeType).toLowerCase(), encoded=clean(req.body?.data);
  const formats={"image/jpeg":"jpg","image/png":"png","image/webp":"webp"};
  if(!formats[mime]||!encoded||encoded.length>3000000) return res.status(400).json({error:"Choose a JPG, PNG or WEBP image no larger than 2 MB."});
  try {
    const buffer=Buffer.from(encoded,"base64");
    if(!buffer.length||buffer.length>2*1024*1024) return res.status(400).json({error:"Profile image must be no larger than 2 MB."});
    const key="super-admin/"+req.user.id+"/avatar."+formats[mime];
    const uploaded=await db.storage.from("stc-media").upload(key,buffer,{contentType:mime,upsert:true});
    if(uploaded.error) return sendError(res,new Error(uploaded.error.message),500);
    const imageUrl=db.storage.from("stc-media").getPublicUrl(key).data.publicUrl;
    await authDatabasePool.query('UPDATE auth."user" SET image=$1,"updatedAt"=NOW() WHERE id=$2',[imageUrl,req.user.id]);
    await audit(req.user,"update_admin_avatar","profiles",req.user.id,{mime_type:mime,size_bytes:buffer.length});
    res.json({message:"Profile photo updated.",image:imageUrl});
  } catch(error){return sendError(res,error,500);}
});
app.get("/api/auth/me", requireUser, async (req, res) => {
  const { data: profile } = await db.from("stc_profiles")
    .select("full_name,phone,company,account_type,institution,department,study_level,student_number").eq("user_id", req.user.id).maybeSingle();
  const role = await resolveAccountRole(req.user);
  res.json({
    user: { id: req.user.id, email: req.user.email, name: req.user.name, image: req.user.image || null }, profile,
    role,
    is_admin: role === "super_admin"
  });
});

app.post("/api/account/profile", requireUser, async (req, res) => {
  const full_name = clean(req.body?.full_name);
  const account_type = ["student", "client"].includes(req.body?.account_type) ? req.body.account_type : null;
  const phone = clean(req.body?.phone);
  const company = clean(req.body?.company);
  if (!full_name || full_name.length > 120 || !account_type || phone.length > 40 || company.length > 160) {
    return res.status(400).json({ error: "Check your account profile details." });
  }
  const profile = {
    user_id: req.user.id, full_name, account_type, phone: phone || null,
    institution: null, department: null, study_level: null, company: company || null
  };
  if (account_type === "student") {
    profile.student_number = "STC-STU-" + crypto.randomUUID().slice(0, 8).toUpperCase();
  }
  const { data, error } = await db.from("stc_profiles")
    .upsert(profile, { onConflict: "user_id" })
    .select("user_id,full_name,account_type,student_number").single();
  if (error) return sendError(res, error, 400);
  res.status(201).json({ profile: data, role: account_type });
});

// Student self-service profile update. Student number and account type remain server-controlled.
app.patch("/api/student/profile", requireUser, async (req,res) => {
  const uid=req.user.id;
  const full_name=clean(req.body?.full_name), phone=clean(req.body?.phone);
  if(!full_name||full_name.length>120||phone.length>40)
    return res.status(400).json({error:"Enter a valid full name and phone number."});
  try {
    const current=await db.from("stc_profiles").select("account_type,student_number").eq("user_id",uid).maybeSingle();
    if(current.error)return sendError(res,current.error,500);
    if(current.data?.account_type!=="student")return res.status(403).json({error:"A student account is required."});
    const updated=await db.from("stc_profiles").update({full_name,phone:phone||null}).eq("user_id",uid).select("full_name,phone,institution,department,study_level,student_number").single();
    if(updated.error)return sendError(res,updated.error,400);
    await authDatabasePool.query('UPDATE auth."user" SET name=$1,"updatedAt"=NOW() WHERE id=$2',[full_name,uid]);
    await audit(req.user,"update_student_profile","profiles",uid,{fields:["full_name","phone","institution","department","study_level"]});
    res.json({message:"Your student profile has been updated.",profile:updated.data});
  } catch(error){return sendError(res,error,500);}
});

// Student profile photo upload; stored in STC media and linked to the authenticated user only.
app.post("/api/student/profile/avatar", requireUser, async (req,res) => {
  const uid=req.user.id, mime=clean(req.body?.mimeType).toLowerCase(), encoded=clean(req.body?.data);
  const formats={"image/jpeg":"jpg","image/png":"png","image/webp":"webp"};
  if(!formats[mime]||!encoded||encoded.length>3000000)return res.status(400).json({error:"Choose a JPG, PNG or WEBP image no larger than 2 MB."});
  try {
    const profile=await db.from("stc_profiles").select("account_type").eq("user_id",uid).maybeSingle();
    if(profile.error)return sendError(res,profile.error,500);
    if(profile.data?.account_type!=="student")return res.status(403).json({error:"A student account is required."});
    const buffer=Buffer.from(encoded,"base64");
    if(!buffer.length||buffer.length>2*1024*1024)return res.status(400).json({error:"Profile image must be no larger than 2 MB."});
    const key="students/"+uid+"/avatar."+formats[mime];
    const uploaded=await db.storage.from("stc-media").upload(key,buffer,{contentType:mime,upsert:true});
    if(uploaded.error)return sendError(res,new Error(uploaded.error.message),500);
    const imageUrl=db.storage.from("stc-media").getPublicUrl(key).data.publicUrl;
    const saved=await db.from("stc_profiles").update({avatar_key:key}).eq("user_id",uid);
    if(saved.error)return sendError(res,saved.error,500);
    await authDatabasePool.query('UPDATE auth."user" SET image=$1,"updatedAt"=NOW() WHERE id=$2',[imageUrl,uid]);
    await audit(req.user,"update_student_avatar","profiles",uid,{mime_type:mime,size_bytes:buffer.length});
    res.json({message:"Your profile photo has been updated.",image:imageUrl});
  } catch(error){return sendError(res,error,500);}
});

// Student dashboard data is isolated to the authenticated student's own records.
app.get("/api/student/dashboard", requireUser, async (req, res) => {
  const uid = req.user.id;
  const { data: profile, error: profileError } = await db.from("stc_profiles")
    .select("full_name,phone,institution,department,study_level,student_number,avatar_key,account_type")
    .eq("user_id", uid).maybeSingle();
  if (profileError) return sendError(res, profileError, 500);
  if (profile?.account_type !== "student") return res.status(403).json({ error: "A student account is required." });
  const results = await Promise.all([
    db.from("stc_training_enrollments").select("*").eq("user_id", uid).order("created_at", { ascending: false }),
    db.from("stc_notifications").select("*").eq("user_id", uid).order("created_at", { ascending: false }).limit(30),
    db.from("stc_certificates").select("*").eq("user_id", uid).eq("status", "issued").order("issued_at", { ascending: false }),
    db.from("stc_awards").select("*").eq("user_id", uid).eq("status", "issued").order("issued_at", { ascending: false }),
    db.from("stc_invoices").select("*").eq("client_user_id", uid).order("created_at", { ascending: false }),
    db.from("stc_payments").select("id,invoice_id,reference,amount,currency,method,status,transaction_reference,receipt_submitted_at,rejection_reason,receipt_key,created_at").eq("client_user_id", uid).order("created_at", { ascending: false }),
    db.from("stc_tickets").select("id,subject,message,status,priority,category,created_at,updated_at,closed_at").eq("client_user_id", uid).order("created_at", { ascending: false })
  ]);
  const error = results.find(item => item.error)?.error;
  if (error) return sendError(res, error, 500);
  const studentCertificates=await Promise.all((results[2].data||[]).map(async item=>({
    ...item,signature_key:undefined,certificate_file_key:undefined,
    signature_url:item.signature_key?(await db.storage.from("stc-private-files").createSignedUrl(item.signature_key,600)).data?.signedUrl||null:null,
    payment_receipt_url:item.payment_receipt_key?(await db.storage.from("stc-private-files").createSignedUrl(item.payment_receipt_key,600)).data?.signedUrl||null:null,
    certificate_file_url:item.certificate_file_key?(await db.storage.from("stc-private-files").createSignedUrl(item.certificate_file_key,600)).data?.signedUrl||null:null
  })));
  const studentAwards=await Promise.all((results[3].data||[]).map(async item=>({...item,signature_key:undefined,signature_url:item.signature_key?(await db.storage.from("stc-private-files").createSignedUrl(item.signature_key,600)).data?.signedUrl||null:null})));
  const studentPayments=await Promise.all((results[5].data||[]).map(async item=>({...item,receipt_key:undefined,receipt_url:item.receipt_key?(await db.storage.from("stc-payment-receipts").createSignedUrl(item.receipt_key,300)).data?.signedUrl||null:null})));
  const studentProfile=profile?{...profile,avatar_url:profile.avatar_key?db.storage.from("stc-media").getPublicUrl(profile.avatar_key).data.publicUrl:null}: {};
  const {data:paymentSettings,error:settingsError}=await db.from("stc_payment_settings").select("bank_name,account_name,account_number,transfer_instructions").eq("id",1).maybeSingle();
  if(settingsError)return sendError(res,settingsError,500);
  res.json({ profile: studentProfile, enrollments: results[0].data || [], notifications: results[1].data || [], certificates: studentCertificates, awards: studentAwards, invoices:results[4].data||[], payments:studentPayments, tickets:results[6].data||[], payment_settings:paymentSettings||null });
});

// Student notification actions are limited to the signed-in student's own records.
app.patch("/api/student/notifications/:id/read",requireUser,async(req,res)=>{
 const {data:p,error:pe}=await db.from("stc_profiles").select("account_type").eq("user_id",req.user.id).maybeSingle();
 if(pe)return sendError(res,pe,500);if(p?.account_type!=="student")return res.status(403).json({error:"A student account is required."});
 const id=Number(req.params.id);if(!Number.isSafeInteger(id)||id<=0)return res.status(400).json({error:"Invalid notification."});
 const {data,error}=await db.from("stc_notifications").update({read_at:new Date().toISOString()}).eq("id",id).eq("user_id",req.user.id).select("id").maybeSingle();
 if(error)return sendError(res,error,500);if(!data)return res.status(404).json({error:"Notification not found."});res.json({message:"Notification marked as read."});
});
app.post("/api/student/notifications/read-all",requireUser,async(req,res)=>{
 const {data:p,error:pe}=await db.from("stc_profiles").select("account_type").eq("user_id",req.user.id).maybeSingle();
 if(pe)return sendError(res,pe,500);if(p?.account_type!=="student")return res.status(403).json({error:"A student account is required."});
 const {error}=await db.from("stc_notifications").update({read_at:new Date().toISOString()}).eq("user_id",req.user.id).is("read_at",null);
 if(error)return sendError(res,error,500);res.json({message:"All notifications marked as read."});
});
// Student helpdesk uses the existing ticket and message records, scoped to the authenticated student.
 app.post("/api/student/tickets",requireUser,async(req,res)=>{
  const {data:p,error:pe}=await db.from("stc_profiles").select("account_type").eq("user_id",req.user.id).maybeSingle();
  if(pe)return sendError(res,pe,500);if(p?.account_type!=="student")return res.status(403).json({error:"A student account is required."});
  const subject=clean(req.body?.subject),message=clean(req.body?.message),category=clean(req.body?.category)||"general",priority=["low","normal","high"].includes(req.body?.priority)?req.body.priority:"normal";
  if(!subject||subject.length>180||!message||message.length>4000)return res.status(400).json({error:"Enter a subject and message (maximum 4,000 characters)."});
  if(!["general","technical","website","training","billing","account","other"].includes(category))return res.status(400).json({error:"Choose a valid support category."});
  const {data,error}=await db.from("stc_tickets").insert({client_user_id:req.user.id,subject,message,category,priority,status:"open"}).select("id,subject,message,status,priority,category,created_at,updated_at").single();
  if(error)return sendError(res,error,500);
  const {error:messageError}=await db.from("stc_messages").insert({ticket_id:data.id,sender_user_id:req.user.id,message});
  if(messageError){console.error("Student ticket first message:",messageError.message);return sendError(res,messageError,500);}
  await audit(req.user,"create_student_ticket","tickets",data.id,{category,priority});
  return res.status(201).json({ticket:data,message:"Your support ticket has been created."});
 });
 app.get("/api/student/tickets/:id/messages",requireUser,async(req,res)=>{
  const {data:p,error:pe}=await db.from("stc_profiles").select("account_type").eq("user_id",req.user.id).maybeSingle();
  if(pe)return sendError(res,pe,500);if(p?.account_type!=="student")return res.status(403).json({error:"A student account is required."});
  const id=Number(req.params.id);if(!Number.isSafeInteger(id)||id<1)return res.status(400).json({error:"Invalid ticket ID."});
  const {data:ticket,error}=await db.from("stc_tickets").select("id").eq("id",id).eq("client_user_id",req.user.id).maybeSingle();
  if(error)return sendError(res,error,500);if(!ticket)return res.status(404).json({error:"Ticket not found."});
  const {data,error:messageError}=await db.from("stc_messages").select("id,sender_user_id,message,created_at").eq("ticket_id",id).eq("is_internal",false).order("created_at",{ascending:true});
  if(messageError)return sendError(res,messageError,500);
  return res.json({messages:data||[]});
 });
 app.post("/api/student/tickets/:id/messages",requireUser,async(req,res)=>{
  const {data:p,error:pe}=await db.from("stc_profiles").select("account_type").eq("user_id",req.user.id).maybeSingle();
  if(pe)return sendError(res,pe,500);if(p?.account_type!=="student")return res.status(403).json({error:"A student account is required."});
  const id=Number(req.params.id),message=clean(req.body?.message);
  if(!Number.isSafeInteger(id)||id<1||!message||message.length>4000)return res.status(400).json({error:"Enter a valid reply (maximum 4,000 characters)."});
  const {data:ticket,error}=await db.from("stc_tickets").select("id,status").eq("id",id).eq("client_user_id",req.user.id).maybeSingle();
  if(error)return sendError(res,error,500);if(!ticket)return res.status(404).json({error:"Ticket not found."});
  if(["resolved","closed"].includes(ticket.status))return res.status(409).json({error:"This ticket is resolved or closed. Reopen it before replying."});
  const {error:insertError}=await db.from("stc_messages").insert({ticket_id:id,sender_user_id:req.user.id,message});
  if(insertError)return sendError(res,insertError,500);
  const {error:updateError}=await db.from("stc_tickets").update({updated_at:new Date().toISOString()}).eq("id",id).eq("client_user_id",req.user.id);
  if(updateError)return sendError(res,updateError,500);
  return res.status(201).json({message:"Your reply has been sent."});
 });
 app.post("/api/student/tickets/:id/reopen",requireUser,async(req,res)=>{
  const {data:p,error:pe}=await db.from("stc_profiles").select("account_type").eq("user_id",req.user.id).maybeSingle();
  if(pe)return sendError(res,pe,500);if(p?.account_type!=="student")return res.status(403).json({error:"A student account is required."});
  const id=Number(req.params.id);if(!Number.isSafeInteger(id)||id<1)return res.status(400).json({error:"Invalid ticket ID."});
  const {data,error}=await db.from("stc_tickets").update({status:"open",closed_at:null,updated_at:new Date().toISOString()}).eq("id",id).eq("client_user_id",req.user.id).in("status",["resolved","closed"]).select("id,status").maybeSingle();
  if(error)return sendError(res,error,500);if(!data)return res.status(404).json({error:"Resolved or closed ticket not found."});
  await audit(req.user,"reopen_student_ticket","tickets",id,{});
  return res.json({ticket:data,message:"Your ticket has been reopened."});
 });
// Student payments use the existing invoice and payment records, scoped to the authenticated student.
app.post("/api/student/invoices/:id/pay", requireUser, async (req,res) => {
  if(!PAYSTACK_SECRET_KEY)return res.status(503).json({error:"Online payments are awaiting Paystack configuration."});
  const {data:profile}=await db.from("stc_profiles").select("account_type").eq("user_id",req.user.id).maybeSingle();
  if(profile?.account_type!=="student")return res.status(403).json({error:"A student account is required."});
  const {data:invoice,error:invoiceError}=await db.from("stc_invoices").select("*").eq("id",Number(req.params.id)).eq("client_user_id",req.user.id).maybeSingle();
  if(invoiceError)return sendError(res,invoiceError,500);
  if(!invoice)return res.status(404).json({error:"Invoice not found."});
  const {data:paidRows,error:paidError}=await db.from("stc_payments").select("amount").eq("invoice_id",invoice.id).eq("status","success");
  if(paidError)return sendError(res,paidError,500);
  const paid=(paidRows||[]).reduce((sum,row)=>sum+Number(row.amount||0),0);
  const outstanding=Math.max(0,Number(invoice.amount)-paid);
  const amount=Math.round(outstanding*100);
  if(!Number.isSafeInteger(amount)||amount<100)return res.status(409).json({error:"No payable balance remains on this invoice."});
  const reference="STC-STU-"+crypto.randomUUID().replace(/-/g,"").toUpperCase();
  const response=await fetch("https://api.paystack.co/transaction/initialize",{method:"POST",headers:{Authorization:"Bearer "+PAYSTACK_SECRET_KEY,"Content-Type":"application/json"},body:JSON.stringify({email:req.user.email,amount,currency:invoice.currency||"NGN",reference,callback_url:(STC_PUBLIC_URL||"https://stc-staging.onrender.com").replace(/\/$/,"")+"/?student-payment=verify",metadata:{invoice_id:invoice.id,client_user_id:req.user.id,account_type:"student"}})});
  const paystack=await response.json();
  if(!response.ok||!paystack.status||!paystack.data?.authorization_url)return res.status(502).json({error:paystack.message||"Paystack could not initialize this payment."});
  const {error}=await db.from("stc_payments").insert({invoice_id:invoice.id,client_user_id:req.user.id,reference,amount:outstanding,currency:invoice.currency||"NGN",method:"paystack",status:"pending",gateway_reference:reference});
  if(error)return sendError(res,error,500);
  res.json({authorization_url:paystack.data.authorization_url,reference});
});
app.get("/api/student/payments/verify", requireUser, async (req,res) => {
  if(!PAYSTACK_SECRET_KEY)return res.status(503).json({error:"Online payments are not configured."});
  const {data:profile}=await db.from("stc_profiles").select("account_type").eq("user_id",req.user.id).maybeSingle();
  if(profile?.account_type!=="student")return res.status(403).json({error:"A student account is required."});
  const reference=clean(req.query.reference);
  if(!reference||reference.length>100)return res.status(400).json({error:"Invalid payment reference."});
  const {data:payment,error}=await db.from("stc_payments").select("*").eq("reference",reference).eq("client_user_id",req.user.id).maybeSingle();
  if(error)return sendError(res,error,500);
  if(!payment)return res.status(404).json({error:"Payment record not found."});
  const response=await fetch("https://api.paystack.co/transaction/verify/"+encodeURIComponent(reference),{headers:{Authorization:"Bearer "+PAYSTACK_SECRET_KEY}});
  const result=await response.json();
  if(!response.ok||!result.status||result.data?.status!=="success")return res.status(400).json({error:"Paystack has not confirmed this payment."});
  if(result.data.amount!==Math.round(Number(payment.amount)*100)||result.data.currency!==payment.currency||result.data.reference!==reference)return res.status(400).json({error:"Verified payment does not match the invoice amount and currency."});
  const {error:updateError}=await db.from("stc_payments").update({status:"success",verified_by:"paystack",verified_at:new Date().toISOString(),gateway_reference:reference}).eq("id",payment.id);
  if(updateError)return sendError(res,updateError,500);
  if(payment.invoice_id){try{await syncInvoicePaymentStatus(payment.invoice_id,req.user.id);}catch(e){return sendError(res,e,500);}}
  await db.from("stc_notifications").insert({user_id:req.user.id,title:"Payment confirmed",body:"Your payment "+reference+" has been confirmed."});
  res.json({message:"Payment verified successfully.",reference});
});
app.post("/api/student/invoices/:id/bank-transfer", requireUser, async (req,res) => {
  const {data:profile}=await db.from("stc_profiles").select("account_type").eq("user_id",req.user.id).maybeSingle();
  if(profile?.account_type!=="student")return res.status(403).json({error:"A student account is required."});
  const invoiceId=Number(req.params.id),transaction_reference=clean(req.body?.transaction_reference),base64=clean(req.body?.receipt_base64),filename=clean(req.body?.filename),contentType=clean(req.body?.content_type);
  if(!Number.isSafeInteger(invoiceId)||invoiceId<1||!transaction_reference||transaction_reference.length>120||!base64||!["image/jpeg","image/png","image/webp","application/pdf"].includes(contentType))return res.status(400).json({error:"Provide the transfer reference and a JPG, PNG, WEBP or PDF receipt."});
  const {data:invoice,error:invoiceError}=await db.from("stc_invoices").select("*").eq("id",invoiceId).eq("client_user_id",req.user.id).maybeSingle();
  if(invoiceError)return sendError(res,invoiceError,500);
  if(!invoice)return res.status(404).json({error:"Invoice not found."});
  const bytes=Buffer.from(base64.replace(/^data:[^;]+;base64,/,""),"base64");
  if(!bytes.length||bytes.length>5*1024*1024)return res.status(400).json({error:"Receipt must be 5 MB or smaller."});
  const amount=Number(req.body?.amount);
  const {data:paidRows,error:paidError}=await db.from("stc_payments").select("amount").eq("invoice_id",invoice.id).eq("status","success");
  if(paidError)return sendError(res,paidError,500);
  const paid=(paidRows||[]).reduce((sum,row)=>sum+Number(row.amount||0),0),outstanding=Math.max(0,Number(invoice.amount)-paid);
  if(!Number.isFinite(amount)||amount<=0||amount>outstanding+0.01)return res.status(400).json({error:"Enter a valid payment amount not exceeding the invoice balance."});
  const key="receipts/"+req.user.id+"/"+crypto.randomUUID()+(contentType==="application/pdf"?".pdf":contentType==="image/png"?".png":contentType==="image/webp"?".webp":".jpg");
  const {error:uploadError}=await db.storage.from("stc-payment-receipts").upload(key,bytes,{contentType,upsert:false});
  if(uploadError)return sendError(res,uploadError,400);
  const reference="STC-BT-"+crypto.randomUUID().replace(/-/g,"").slice(0,18).toUpperCase();
  const {data,error}=await db.from("stc_payments").insert({invoice_id:invoice.id,client_user_id:req.user.id,reference,amount,currency:invoice.currency||"NGN",method:"bank_transfer",status:"pending_verification",receipt_key:key,transaction_reference,receipt_submitted_at:new Date().toISOString(),notes:filename.slice(0,160)}).select("id,reference,amount,currency,status,created_at").single();
  if(error){await db.storage.from("stc-payment-receipts").remove([key]);return sendError(res,error,400);}
  await db.from("stc_notifications").insert({user_id:req.user.id,title:"Transfer receipt received",body:"Your transfer receipt "+reference+" is awaiting STC finance verification."});
  res.status(201).json({payment:data,message:"Receipt submitted. STC Finance will verify your bank transfer."});
});

// Client portal
app.get("/api/client/dashboard", requireUser, async (req, res) => {
  const uid = req.user.id;
  const results = await Promise.all([
    db.from("stc_profiles").select("full_name,phone,company,account_type,institution,department,study_level,student_number,avatar_key").eq("user_id", uid).maybeSingle(),
    db.from("stc_enquiries").select("id,name,email,phone,service,subject,message,status,created_at").eq("email", String(req.user.email||"").toLowerCase()).order("created_at", { ascending: false }).limit(100),
    db.from("stc_projects").select("id,project_reference,title,description,service,status,progress,start_date,due_date,priority,budget_amount,currency,project_manager,assigned_team,deliverables,created_at,updated_at").eq("client_user_id", uid).order("created_at", { ascending: false }),
    db.from("stc_quotes").select("*").eq("client_user_id", uid).order("created_at", { ascending: false }),
    db.from("stc_invoices").select("*").eq("client_user_id", uid).order("created_at", { ascending: false }),
    db.from("stc_payments").select("id,invoice_id,reference,amount,currency,method,status,transaction_reference,receipt_submitted_at,rejection_reason,created_at").eq("client_user_id", uid).order("created_at", { ascending: false }),
    db.from("stc_tickets").select("*").eq("client_user_id", uid).order("created_at", { ascending: false }),
    db.from("stc_notifications").select("*").eq("user_id", uid).order("created_at", { ascending: false }).limit(30),
    db.from("stc_training_enrollments").select("*").eq("user_id", uid).order("created_at", { ascending: false })
  ]);
  const error = results.find(item => item.error)?.error;
  if (error) return sendError(res, error, 500);
  const [profile, enquiries, projects, quotes, invoices, payments, tickets, notifications, enrollments] = results;
  const [certificates, awards] = await Promise.all([
    db.from("stc_certificates").select("*").eq("user_id", uid).eq("status", "issued").order("issued_at", { ascending: false }),
    db.from("stc_awards").select("*").eq("user_id", uid).eq("status", "issued").order("issued_at", { ascending: false })
  ]);
  if (certificates.error || awards.error) return sendError(res, certificates.error || awards.error, 500);
  const avatarUrl = profile.data?.avatar_key ? (await db.storage.from("stc-private-files").createSignedUrl(profile.data.avatar_key, 600)).data?.signedUrl || null : null;
  const signedCertificates = await Promise.all((certificates.data || []).map(async item => ({
    ...item,signature_key:undefined,certificate_file_key:undefined,
    signature_url:item.signature_key?(await db.storage.from("stc-private-files").createSignedUrl(item.signature_key,600)).data?.signedUrl||null:null,
    certificate_file_url:item.certificate_file_key?(await db.storage.from("stc-private-files").createSignedUrl(item.certificate_file_key,600)).data?.signedUrl||null:null
  })));
  const signedAwards = await Promise.all((awards.data || []).map(async item => ({ ...item, signature_url: item.signature_key ? (await db.storage.from("stc-private-files").createSignedUrl(item.signature_key, 600)).data?.signedUrl || null : null })));
  res.json({
    profile: profile.data || {}, enquiries: enquiries.data || [], projects: projects.data || [], quotes: quotes.data || [],
    invoices: invoices.data || [], payments: payments.data || [],
    tickets: tickets.data || [], notifications: notifications.data || [], enrollments: enrollments.data || [],
    certificates: signedCertificates, awards: signedAwards, avatar_url: avatarUrl
  });
});
app.patch("/api/client/profile", requireUser, async (req, res) => {
  const full_name = clean(req.body?.full_name);
  const phone = clean(req.body?.phone);
  const company = clean(req.body?.company);
  if (!full_name || full_name.length > 120 || phone.length > 40 || company.length > 160) {
    return res.status(400).json({ error: "Check your profile details." });
  }
  const { error } = await db.from("stc_profiles")
    .upsert({ user_id: req.user.id, full_name, phone, company }, { onConflict: "user_id" });
  if (error) return sendError(res, error, 500);
  res.json({ message: "Profile updated." });
});
app.post("/api/client/requests", requireUser, async (req, res) => {
  const service=clean(req.body?.service),subject=clean(req.body?.subject),message=clean(req.body?.message);
  const phone=clean(req.body?.phone);
  const institution=clean(req.body?.institution),department=clean(req.body?.department),studyLevel=clean(req.body?.study_level);
  if(!service||!subject||!message||service.length>120||subject.length>180||message.length>4000||phone.length>40)return res.status(400).json({error:"Complete the required service request fields."});
  const needsAcademic=/siwes|industrial\s*training|\bIT\b/i.test(service);
  if(needsAcademic&&(!institution||!department||!studyLevel))return res.status(400).json({error:"Institution, department and study level are required for SIWES or Industrial Training applications."});
  const {data:profile}=await db.from("stc_profiles").select("full_name,phone").eq("user_id",req.user.id).maybeSingle();
  const fullName=clean(profile?.full_name||req.user.name||"STC Client");
  const applicantPhone=phone||clean(profile?.phone);
  const details=[message,needsAcademic?"\n\nAcademic information:\nInstitution: "+institution+"\nDepartment: "+department+"\nStudy level: "+studyLevel:""].join("");
  const {data,error}=await db.from("stc_enquiries").insert({
    name:fullName,email:String(req.user.email||"").toLowerCase(),phone:applicantPhone||null,
    service,subject,message:details
  }).select("id,service,subject,status,created_at").single();
  if(error)return sendError(res,error,500);
  try{await sendStcEmail({to:adminEmail||"stanleytechconnect@gmail.com",subject:"New client service request: "+subject,text:["New authenticated client service request","","Reference: "+data.id,"Client: "+fullName,"Email: "+req.user.email,"Phone: "+(applicantPhone||"Not provided"),"Service: "+service,"Subject: "+subject,"","Request:",details].join("\n"),replyTo:req.user.email});}
  catch(emailError){console.error("STC client request notification failed:",emailError.message);}
  res.status(201).json({message:"Your service request has been submitted.",request:data});
});

app.post("/api/client/quotes/:id/decision", requireUser, async (req,res) => {
  const quoteId=String(req.params.id||"").trim();
  const decision=clean(req.body?.decision);
  if(!quoteId||quoteId.length>80||!["accepted","rejected"].includes(decision))return res.status(400).json({error:"Choose a valid quotation decision."});
  const now=new Date().toISOString();
  const updates=decision==="accepted"?{status:"accepted",accepted_at:now}:{status:"rejected",rejected_at:now};
  const {data,error}=await db.from("stc_quotes").update(updates).eq("id",quoteId).eq("client_user_id",req.user.id).eq("status","sent").select("id,reference,status").maybeSingle();
  if(error)return sendError(res,error,500);
  if(!data)return res.status(409).json({error:"This quotation is no longer awaiting a response, or it does not belong to your account. Refresh your quotations and try again."});
  try{await sendStcEmail({to:adminEmail||"stanleytechconnect@gmail.com",subject:"Client "+decision+" quotation "+(data.reference||data.id),text:["A client has "+decision+" a quotation.","","Quotation: "+(data.reference||data.id),"Client: "+(req.user.name||req.user.email),"Email: "+req.user.email,"Decision: "+decision].join("\n"),replyTo:req.user.email});}
  catch(emailError){console.error("STC quote decision notification failed:",emailError.message);}
  res.json({message:decision==="accepted"?"Quotation accepted successfully. STC has been notified.":"Quotation declined. STC has been notified.",quote:data});
});

app.post("/api/client/tickets", requireUser, async (req, res) => {
  const subject = clean(req.body?.subject);
  const message = clean(req.body?.message);
  const category = ["general","project","service","billing","technical","account"].includes(req.body?.category) ? req.body.category : "general";
  const priority = ["low", "normal", "high"].includes(req.body?.priority) ? req.body.priority : "normal";
  if (!subject || !message || subject.length > 180 || message.length > 4000) {
    return res.status(400).json({ error: "Enter a subject and message." });
  }
  const { data, error } = await db.from("stc_tickets")
    .insert({ client_user_id: req.user.id, subject, message, category, priority }).select("id,subject,status,priority,category,created_at").single();
  if (error) return sendError(res, error, 500);
  const { error: messageError } = await db.from("stc_messages").insert({
    ticket_id: data.id, sender_user_id: req.user.id, message
  });
  if (messageError) console.error("Ticket first message:", messageError.message);
  try {
    await sendStcEmail({
      to: adminEmail || "stanleytechconnect@gmail.com",
      subject: "New client support ticket #" + data.id + ": " + subject,
      text: ["A new support ticket was submitted through the STC client workspace.","","Ticket: #" + data.id,"Client: " + (req.user.name || req.user.email),"Email: " + req.user.email,"Category: " + category,"Priority: " + priority,"","Message:",message].join("\n"),
      replyTo: req.user.email
    });
  } catch (emailError) { console.error("STC support ticket notification failed:", emailError.message); }
  res.status(201).json({ message: "Support ticket created. STC has been notified.", id: data.id, ticket: data });
});
app.get("/api/client/tickets/:id/messages", requireUser, async (req, res) => {
  const id = Number(req.params.id);
  const { data: ticket } = await db.from("stc_tickets").select("id")
    .eq("id", id).eq("client_user_id", req.user.id).maybeSingle();
  if (!ticket) return res.status(404).json({ error: "Ticket not found." });
  const { data, error } = await db.from("stc_messages")
    .select("id,sender_user_id,message,created_at").eq("ticket_id", id).eq("is_internal", false).order("created_at");
  if (error) return sendError(res, error, 500);
  res.json({ messages: data || [] });
});
app.post("/api/client/tickets/:id/messages", requireUser, async (req, res) => {
  const id = Number(req.params.id);
  const message = clean(req.body?.message);
  if (!Number.isSafeInteger(id) || id < 1 || !message || message.length > 4000) return res.status(400).json({ error: "Enter a valid ticket message." });
  const { data: ticket } = await db.from("stc_tickets").select("id,status,subject")
    .eq("id", id).eq("client_user_id", req.user.id).maybeSingle();
  if (!ticket || ticket.status === "closed") return res.status(404).json({ error: "Ticket unavailable or closed." });
  const { error } = await db.from("stc_messages").insert({
    ticket_id: id, sender_user_id: req.user.id, message
  });
  if (error) return sendError(res, error, 500);
  await db.from("stc_tickets").update({ updated_at: new Date().toISOString() }).eq("id", id).eq("client_user_id", req.user.id);
  try {
    await sendStcEmail({
      to: adminEmail || "stanleytechconnect@gmail.com",
      subject: "Client replied to support ticket #" + id,
      text: ["A client has replied to a support ticket.","","Ticket: #" + id,"Subject: " + ticket.subject,"Client: " + (req.user.name || req.user.email),"Email: " + req.user.email,"","Reply:",message].join("\n"),
      replyTo: req.user.email
    });
  } catch (emailError) { console.error("STC support reply notification failed:", emailError.message); }
  res.status(201).json({ message: "Reply sent. STC has been notified." });
});
app.patch("/api/client/notifications/read-all", requireUser, async (req, res) => {
  const { error } = await db.from("stc_notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("user_id", req.user.id).is("read_at", null);
  if (error) return sendError(res, error, 500);
  res.json({ message: "All notifications marked as read." });
});
app.patch("/api/client/notifications/:id/read", requireUser, async (req, res) => {
  const { error } = await db.from("stc_notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("id", Number(req.params.id)).eq("user_id", req.user.id);
  if (error) return sendError(res, error, 500);
  res.json({ message: "Notification marked as read." });
});

// Paystack payment initialization and verification
app.post("/api/client/invoices/:id/pay", requireUser, async (req, res) => {
  if (!PAYSTACK_SECRET_KEY) return res.status(503).json({ error: "Online payments are awaiting Paystack configuration." });
  const { data: invoice } = await db.from("stc_invoices").select("*")
    .eq("id", Number(req.params.id)).eq("client_user_id", req.user.id).maybeSingle();
  if (!invoice) return res.status(404).json({ error: "Invoice not found." });
  if (["paid","cancelled","void","voided"].includes(String(invoice.status||"").toLowerCase())) return res.status(409).json({ error: "This invoice is not available for payment." });
  const {data:successfulPayments,error:paymentLookupError}=await db.from("stc_payments").select("amount").eq("invoice_id",invoice.id).eq("status","success");
  if(paymentLookupError)return sendError(res,paymentLookupError,500);
  const paidSoFar=(successfulPayments||[]).reduce((sum,row)=>sum+Number(row.amount||0),0);
  const outstanding=Math.max(0,Number(invoice.amount)-paidSoFar);
  const amount=Math.round(outstanding*100);
  if(!Number.isSafeInteger(amount)||amount<100)return res.status(409).json({error:"There is no payable balance remaining on this invoice."});
  const reference = "STC-" + crypto.randomUUID().replace(/-/g, "").toUpperCase();
  const paystackResponse = await fetch("https://api.paystack.co/transaction/initialize", {
    method: "POST",
    headers: { Authorization: "Bearer " + PAYSTACK_SECRET_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({
      email: req.user.email, amount, currency: invoice.currency || "NGN", reference,
      callback_url: (STC_PUBLIC_URL || "https://stanley-tech-connect.onrender.com").replace(/\/$/, "") + "/?payment=verify",
      metadata: { invoice_id: invoice.id, client_user_id: req.user.id }
    })
  });
  const paystack = await paystackResponse.json();
  if (!paystackResponse.ok || !paystack.status || !paystack.data?.authorization_url) {
    return res.status(502).json({ error: paystack.message || "Paystack could not initialize this payment." });
  }
  const { error } = await db.from("stc_payments").insert({
    invoice_id: invoice.id, client_user_id: req.user.id, reference,
    amount: outstanding, currency: invoice.currency || "NGN",
    method: "paystack", status: "pending", gateway_reference: reference
  });
  if (error) return sendError(res, error, 500);
  res.json({ authorization_url: paystack.data.authorization_url, reference });
});
app.get("/api/client/payments/verify", requireUser, async (req, res) => {
  if (!PAYSTACK_SECRET_KEY) return res.status(503).json({ error: "Online payments are not configured." });
  const reference = clean(req.query.reference);
  if (!reference || reference.length > 100) return res.status(400).json({ error: "Invalid payment reference." });
  const { data: payment } = await db.from("stc_payments").select("*")
    .eq("reference", reference).eq("client_user_id", req.user.id).maybeSingle();
  if (!payment) return res.status(404).json({ error: "Payment record not found." });
  const response = await fetch("https://api.paystack.co/transaction/verify/" + encodeURIComponent(reference), {
    headers: { Authorization: "Bearer " + PAYSTACK_SECRET_KEY }
  });
  const result = await response.json();
  if (!response.ok || !result.status || result.data?.status !== "success") {
    return res.status(400).json({ error: "Paystack has not confirmed this payment." });
  }
  const expected = Math.round(Number(payment.amount) * 100);
  if (result.data.amount !== expected || result.data.currency !== payment.currency || result.data.reference !== reference) {
    return res.status(400).json({ error: "Verified payment does not match the invoice amount and currency." });
  }
  const { error } = await db.from("stc_payments").update({
    status: "success", verified_by: "paystack", verified_at: new Date().toISOString(),
    gateway_reference: reference
  }).eq("id", payment.id);
  if (error) return sendError(res, error, 500);
  if (payment.invoice_id) {
    try { await syncInvoicePaymentStatus(payment.invoice_id,req.user.id); }
    catch(syncError){ return sendError(res,syncError,500); }
  }
  res.json({ message: "Payment verified successfully.", reference });
});

// CEO and staff workspace
app.get("/api/admin/dashboard", requireStaff, async (req, res) => {
  if (!["super_admin", "manager"].includes(req.staffRole)) return res.status(403).json({ error: "Your staff role does not have access to the management overview." });
  const labels = [
    "enquiry count","project count","invoice count","support ticket count","payment count","student count",
    "training enrolment count","issued certificate count","issued award count","profile count","client count",
    "active staff count","service count","published post count","portfolio count","media count",
    "recent enquiries","recent projects","recent support tickets","project status data","payment summary data",
    "enrolment status data","enquiry status data","recent audit activity","administrator notifications"
  ];
  const results = await Promise.all([
    db.from("stc_enquiries").select("id", { count:"exact", head:true }),
    db.from("stc_projects").select("id", { count:"exact", head:true }),
    db.from("stc_invoices").select("id", { count:"exact", head:true }),
    db.from("stc_tickets").select("id", { count:"exact", head:true }),
    db.from("stc_payments").select("id", { count:"exact", head:true }),
    db.from("stc_profiles").select("user_id", { count:"exact", head:true }).eq("account_type","student"),
    db.from("stc_training_enrollments").select("id", { count:"exact", head:true }),
    db.from("stc_certificates").select("id", { count:"exact", head:true }).eq("status","issued"),
    db.from("stc_awards").select("id", { count:"exact", head:true }).eq("status","issued"),
    db.from("stc_profiles").select("user_id", { count:"exact", head:true }),
    db.from("stc_profiles").select("user_id", { count:"exact", head:true }).eq("account_type","client"),
    db.from("stc_staff_roles").select("user_id", { count:"exact", head:true }).eq("is_active",true),
    db.from("stc_services").select("id", { count:"exact", head:true }),
    db.from("stc_posts").select("id", { count:"exact", head:true }),
    db.from("stc_portfolio").select("id", { count:"exact", head:true }),
    db.from("stc_media").select("id", { count:"exact", head:true }),
    db.from("stc_enquiries").select("*").order("created_at", { ascending:false }).limit(8),
    db.from("stc_projects").select("*").order("created_at", { ascending:false }).limit(8),
    db.from("stc_tickets").select("*").order("created_at", { ascending:false }).limit(8),
    db.from("stc_projects").select("status,created_at").order("created_at", { ascending:false }).limit(1000),
    db.from("stc_payments").select("amount,currency,status,created_at").order("created_at", { ascending:false }).limit(1000),
    db.from("stc_training_enrollments").select("status,created_at").order("created_at", { ascending:false }).limit(1000),
    db.from("stc_enquiries").select("status,created_at").order("created_at", { ascending:false }).limit(1000),
    db.from("stc_audit_logs").select("actor,action,entity,entity_id,created_at,details").order("created_at", { ascending:false }).limit(12),
    db.from("stc_notifications").select("*").eq("user_id",req.user.id).order("created_at", { ascending:false }).limit(8)
  ]);
  const failedIndex = results.findIndex(item => item.error);
  if (failedIndex !== -1) {
    console.error("STC_ADMIN_DASHBOARD_QUERY_FAILED", JSON.stringify({ query:labels[failedIndex], error:results[failedIndex].error }));
    return res.status(503).json({ error:"The dashboard could not load its "+labels[failedIndex]+". Your sign-in is still active; please try again shortly." });
  }
  const count = index => results[index].count || 0;
  const groupByStatus = rows => (rows || []).reduce((groups,row) => {
    const key = String(row.status || "unspecified").toLowerCase();
    groups[key] = (groups[key] || 0) + 1;
    return groups;
  }, {});
  const monthlyActivity = {};
  const monthCutoff = new Date();
  monthCutoff.setMonth(monthCutoff.getMonth() - 5);
  for (const rows of [results[19].data,results[20].data,results[21].data,results[22].data]) {
    for (const row of rows || []) {
      const date = new Date(row.created_at);
      if (!Number.isFinite(date.getTime()) || date < monthCutoff) continue;
      const month = date.toISOString().slice(0,7);
      monthlyActivity[month] = (monthlyActivity[month] || 0) + 1;
    }
  }
  const revenueByCurrency = {};
  for (const payment of results[20].data || []) {
    if (String(payment.status).toLowerCase() !== "success") continue;
    const currency = String(payment.currency || "Unspecified").toUpperCase();
    const amount = Number(payment.amount);
    if (Number.isFinite(amount)) revenueByCurrency[currency] = (revenueByCurrency[currency] || 0) + amount;
  }
  res.json({
    role:req.staffRole,
    metrics:{
      enquiries:count(0),projects:count(1),invoices:count(2),tickets:count(3),payments:count(4),
      students:count(5),training_applications:count(6),certificates_issued:count(7),awards_issued:count(8),
      profiles:count(9),clients:count(10),staff:count(11),services:count(12),posts:count(13),
      portfolio:count(14),media:count(15)
    },
    enquiries:results[16].data||[],projects:results[17].data||[],tickets:results[18].data||[],
    analytics:{
      project_status:groupByStatus(results[19].data),
      payment_status:groupByStatus(results[20].data),
      enrolment_status:groupByStatus(results[21].data),
      enquiry_status:groupByStatus(results[22].data),
      revenue_by_currency:revenueByCurrency,monthly_activity:monthlyActivity
    },
    activity:results[23].data||[],notifications:results[24].data||[]
  });
});


// Account security, private profile photos and credentials
app.post("/api/auth/password/reset", authLimiter, async (req, res) => {
  const email = clean(req.body?.email).toLowerCase();
  if (!validEmail(email)) return res.status(400).json({ error: "Enter the email address on your STC account." });
  const redirectTo = (process.env.BETTER_AUTH_URL || "https://stc-staging.onrender.com").replace(/\/$/, "") + "/?password-reset=1";
  try {
    await auth.api.requestPasswordReset({ body: { email, redirectTo } });
    res.json({ message: "If an account exists for that email, a secure password-reset link has been sent." });
  } catch (error) {
    return sendError(res, error, 400);
  }
});
app.post("/api/auth/password/change", requireUser, authLimiter, async (req, res) => {
  const current_password = typeof req.body?.current_password === "string" ? req.body.current_password : "";
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  if (!current_password || password.length < 10 || password.length > 128) {
    return res.status(400).json({ error: "Enter your current password and a new password of at least 10 characters." });
  }
  try {
    await auth.api.changePassword({
      body: { currentPassword: current_password, newPassword: password, revokeOtherSessions: true },
      headers: fromNodeHeaders(req.headers)
    });
  } catch (error) {
    return sendError(res, error, 400);
  }
  await audit(req.user, "change_password", "auth_user", req.user.id, {});
  res.json({ message: "Your password has been changed successfully." });
});
app.post("/api/auth/password/update", authLimiter, async (req, res) => {
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  const token = clean(req.body?.token);
  if (password.length < 10 || password.length > 128 || !token) {
    return res.status(400).json({ error: "Use a password between 10 and 128 characters and provide the reset token." });
  }
  try {
    await auth.api.resetPassword({ body: { newPassword: password, token } });
    res.json({ message: "Your password has been updated. You can now sign in." });
  } catch (error) {
    return sendError(res, error, 400);
  }
});
app.post("/api/account/avatar", requireUser, async (req, res) => {
  const contentType = clean(req.body?.content_type);
  const base64 = clean(req.body?.base64);
  if (!["image/jpeg","image/png","image/webp"].includes(contentType) || !base64) return res.status(400).json({ error: "Choose a JPG, PNG or WEBP profile photo." });
  const bytes = Buffer.from(base64.replace(/^data:[^;]+;base64,/, ""), "base64");
  if (!bytes.length || bytes.length > 3 * 1024 * 1024) return res.status(400).json({ error: "Profile photos must be smaller than 3 MB." });
  const ext = contentType === "image/jpeg" ? "jpg" : contentType.split("/")[1];
  const key = "avatars/" + req.user.id + "/" + crypto.randomUUID() + "." + ext;
  const { error: uploadError } = await db.storage.from("stc-private-files").upload(key, bytes, { contentType, upsert: false });
  if (uploadError) return sendError(res, uploadError, 400);
  const { data: old } = await db.from("stc_profiles").select("avatar_key").eq("user_id", req.user.id).maybeSingle();
  const { error } = await db.from("stc_profiles").upsert({ user_id: req.user.id, avatar_key: key, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  if (error) { await db.storage.from("stc-private-files").remove([key]); return sendError(res, error, 400); }
  if (old?.avatar_key) await db.storage.from("stc-private-files").remove([old.avatar_key]);
  const signed = await db.storage.from("stc-private-files").createSignedUrl(key, 600);
  await audit(req.user, "update_profile_photo", "profiles", req.user.id, {});
  res.json({ message: "Profile photo updated.", avatar_url: signed.data?.signedUrl || null });
});
app.get("/api/account/avatar", requireUser, async (req, res) => {
  const { data, error } = await db.from("stc_profiles").select("avatar_key").eq("user_id", req.user.id).maybeSingle();
  if (error) return sendError(res, error, 500);
  if (!data?.avatar_key) return res.status(404).json({ error: "No profile photo has been uploaded." });
  const signed = await db.storage.from("stc-private-files").createSignedUrl(data.avatar_key, 600);
  if (signed.error) return sendError(res, signed.error, 500);
  res.json({ url: signed.data.signedUrl, expires_in: 600 });
});

// CEO electronic signature and issuance workflow
app.get("/api/admin/signature", requireStaff, async (req, res) => {
  if (req.staffRole !== "super_admin") return res.status(403).json({ error: "Only the CEO administrator can manage the official signature." });
  let { data, error } = await db.from("stc_brand_signatures").select("*").eq("id",1).maybeSingle();
  if (error) return sendError(res, error, 500);
  if (!data) { const seeded=await db.from("stc_brand_signatures").upsert({id:1,signer_name:"Vincent Stanley Azubuike",signer_title:"Founder & Chief Executive Officer"},{onConflict:"id"}).select("*").single(); data=seeded.data; error=seeded.error; if(error)return sendError(res,error,500); }
  const signature_url = data?.signature_key ? (await db.storage.from("stc-private-files").createSignedUrl(data.signature_key,600)).data?.signedUrl || null : null;
  res.json({ signature: { ...(data||{}), signer_name:data?.signer_name||"Vincent Stanley Azubuike", signer_title:data?.signer_title||"Founder & Chief Executive Officer" }, signature_url });
});
app.put("/api/admin/signature", requireStaff, async (req, res) => {
  if (req.staffRole !== "super_admin") return res.status(403).json({ error: "Only the CEO administrator can sign official STC documents." });
  const signer_name = clean(req.body?.signer_name), signer_title = clean(req.body?.signer_title);
  if (!signer_name || signer_name.length > 120 || !signer_title || signer_title.length > 120) return res.status(400).json({ error: "Enter the signatory name and title." });
  const { data, error } = await db.from("stc_brand_signatures").upsert({ id:1, signer_name, signer_title, updated_by:req.user.id, updated_at:new Date().toISOString() }, { onConflict:"id" }).select("*").single();
  if (error) return sendError(res,error,400);
  await audit(req.user,"update_signatory","brand_signatures",1,{signer_name,signer_title});
  res.json({ signature:data, message:"Signatory details saved." });
});
app.post("/api/admin/signature/upload", requireStaff, async (req, res) => {
  if (req.staffRole !== "super_admin") return res.status(403).json({ error: "Only the CEO administrator can upload the official signature." });
  const base64=clean(req.body?.base64);
  if (!base64.startsWith("data:image/png;base64,")) return res.status(400).json({ error: "Upload a PNG signature image." });
  const bytes=Buffer.from(base64.replace(/^data:image\/png;base64,/,""),"base64");
  if (!bytes.length || bytes.length>1024*1024) return res.status(400).json({ error:"Signature image must be smaller than 1 MB." });
  const key="signatures/stc-ceo-"+crypto.randomUUID()+".png";
  const { error:uploadError }=await db.storage.from("stc-private-files").upload(key,bytes,{contentType:"image/png",upsert:false});
  if(uploadError)return sendError(res,uploadError,400);
  const { data:existing }=await db.from("stc_brand_signatures").select("signature_key").eq("id",1).maybeSingle();
  const { data, error }=await db.from("stc_brand_signatures").upsert({id:1,signer_name:clean(req.body?.signer_name),signer_title:clean(req.body?.signer_title),signature_key:key,updated_by:req.user.id,updated_at:new Date().toISOString()},{onConflict:"id"}).select("*").single();
  if(error){await db.storage.from("stc-private-files").remove([key]);return sendError(res,error,400);}
  if(existing?.signature_key) await db.storage.from("stc-private-files").remove([existing.signature_key]);
  await audit(req.user,"upload_electronic_signature","brand_signatures",1,{});
  res.json({message:"Electronic signature saved.",signature:data});
});
app.post("/api/admin/certificates", requireStaff, async (req,res) => {
  if(req.staffRole!=="super_admin") return res.status(403).json({error:"Only the CEO administrator can issue signed certificates."});
  const user_id=clean(req.body?.user_id), certificate_type=["course","service"].includes(req.body?.certificate_type)?req.body.certificate_type:"course";
  const certificate_title=clean(req.body?.certificate_title)|| (certificate_type==="service"?"Certificate of Service":"Certificate of Completion");
  const programme=clean(req.body?.programme), description=clean(req.body?.description), grade=clean(req.body?.grade);
  const enrollment_id=req.body?.enrollment_id?Number(req.body.enrollment_id):null;
  const project_id=req.body?.project_id?Number(req.body.project_id):null;
  if(!user_id||!programme||programme.length>180||certificate_title.length>160) return res.status(400).json({error:"Select the recipient and enter the course or service."});
  let recipient_name=clean(req.body?.recipient_name);
  if(!recipient_name){const {data:p}=await db.from("stc_profiles").select("full_name,account_type").eq("user_id",user_id).maybeSingle();recipient_name=p?.full_name||"";}
  if(!recipient_name)return res.status(400).json({error:"Recipient profile name is missing."});
  if(certificate_type==="course"){
    if(!enrollment_id)return res.status(400).json({error:"Select a completed course enrolment before issuing its certificate."});
    const {data:e}=await db.from("stc_training_enrollments").select("id,user_id,status,course_name").eq("id",enrollment_id).eq("user_id",user_id).maybeSingle();
    if(!e||e.status!=="completed")return res.status(409).json({error:"Course certificates can only be issued for completed enrolments."});
  }
  if(certificate_type==="service") { if(!project_id)return res.status(400).json({error:"Select a completed client project or service before issuing a service certificate."}); const {data:project}=await db.from("stc_projects").select("id").eq("id",project_id).eq("client_user_id",user_id).eq("status","completed").maybeSingle(); if(!project)return res.status(409).json({error:"Service certificates can only be issued for completed projects belonging to the selected user."}); }
  const {data:sig}=await db.from("stc_brand_signatures").select("signer_name,signer_title,signature_key").eq("id",1).maybeSingle();
  if(!req.body?.custom_file_base64&&(!sig?.signature_key||!sig.signer_name||!sig.signer_title))return res.status(409).json({error:"Save your electronic signature and signatory details before using an STC-designed certificate."});
  let certificate_file_key=null,certificate_file_name=null,certificate_file_type=null;
  if(req.body?.custom_file_base64){
    const raw=clean(req.body.custom_file_base64),match=raw.match(/^data:(application\/pdf|image\/png|image\/jpeg);base64,([A-Za-z0-9+/=]+)$/);
    if(!match)return res.status(400).json({error:"Upload a PDF, PNG or JPG certificate file."});
    const bytes=Buffer.from(match[2],"base64");
    if(!bytes.length||bytes.length>8*1024*1024)return res.status(400).json({error:"Uploaded certificate must be 8 MB or smaller."});
    certificate_file_type=match[1];certificate_file_name=clean(req.body.custom_file_name).replace(/[^a-zA-Z0-9._ -]/g,"").slice(0,180)||"STC-certificate";
    const extension=certificate_file_type==="application/pdf"?"pdf":certificate_file_type==="image/png"?"png":"jpg";
    certificate_file_key="certificates/uploads/"+crypto.randomUUID()+"."+extension;
    const {error:uploadError}=await db.storage.from("stc-private-files").upload(certificate_file_key,bytes,{contentType:certificate_file_type,upsert:false});
    if(uploadError)return sendError(res,uploadError,400);
  }
  const template_key=certificate_file_key?"uploaded":clean(req.body?.template_key)||"stc-classic";
  const certificate_class=certificate_type==="course"?"INT":"CLT";
  const certificate_number="STC-CERT-"+certificate_class+"-"+new Date().getFullYear()+"-"+crypto.randomUUID().replace(/-/g,"").slice(0,10).toUpperCase();
  const period_start_date=clean(req.body?.period_start_date)||null, period_end_date=clean(req.body?.period_end_date)||null;
  if ((period_start_date&&!/^\d{4}-\d{2}-\d{2}$/.test(period_start_date))||(period_end_date&&!/^\d{4}-\d{2}-\d{2}$/.test(period_end_date))) return res.status(400).json({error:"Enter valid programme start and end dates."});
  if(period_start_date&&period_end_date&&period_end_date<period_start_date)return res.status(400).json({error:"The programme end date cannot be before its start date."});
  const {data,error}=await db.from("stc_certificates").insert({user_id,enrollment_id,project_id:certificate_type==="service"?project_id:null,certificate_number,recipient_name,programme,certificate_title,description,grade,certificate_type,service_name:certificate_type==="service"?programme:null,period_start_date,period_end_date,issued_at:new Date().toISOString(),signer_name:sig.signer_name,signer_title:sig.signer_title,signature_key:sig.signature_key,template_key,certificate_file_key,certificate_file_name,certificate_file_type,created_by:req.user.id,status:"issued"}).select("*").single();
  if(error){if(certificate_file_key)await db.storage.from("stc-private-files").remove([certificate_file_key]);return sendError(res,error,400);}
  await db.from("stc_notifications").insert({user_id,title:"A new STC certificate is ready",body:"Your "+programme+" certificate "+certificate_number+" is now available in your STC workspace."});
  await audit(req.user,"issue_certificate","certificates",data.id,{certificate_number,certificate_type});
  res.status(201).json({certificate:data,message:"Certificate issued successfully."});
});

app.post("/api/admin/external-certificates", requireStaff, async (req,res) => {
  if(req.staffRole!=="super_admin") return res.status(403).json({error:"Only the Super Admin can register external certificate orders."});
  const recipient_name=clean(req.body?.recipient_name), recipient_email=clean(req.body?.recipient_email).toLowerCase();
  const recipient_organisation=clean(req.body?.recipient_organisation), programme=clean(req.body?.programme);
  const certificate_title=clean(req.body?.certificate_title)||"Certificate of Recognition";
  const description=clean(req.body?.description), amount=Number(req.body?.amount), currency=clean(req.body?.currency||"NGN").toUpperCase();
  const payment_reference=clean(req.body?.payment_reference), receiptBase64=clean(req.body?.receipt_base64), receiptName=clean(req.body?.receipt_name);
  if(!recipient_name||recipient_name.length>120||!validEmail(recipient_email)||!programme||programme.length>180||certificate_title.length>160)
    return res.status(400).json({error:"Enter the recipient's full name, valid email, certificate title and programme."});
  if(!Number.isFinite(amount)||amount<=0||amount>100000000||!["NGN","USD","GBP","EUR"].includes(currency))
    return res.status(400).json({error:"Enter a valid certificate fee and supported currency."});
  if(payment_reference.length>120)return res.status(400).json({error:"Payment reference is too long."});
  const {data:sig}=await db.from("stc_brand_signatures").select("signer_name,signer_title,signature_key").eq("id",1).maybeSingle();
  if(!sig?.signature_key||!sig.signer_name||!sig.signer_title)return res.status(409).json({error:"Save the official STC electronic signature before registering external certificates."});
  let payment_receipt_key=null,payment_receipt_name=null;
  if(receiptBase64){
    const match=receiptBase64.match(/^data:(application\/pdf|image\/png|image\/jpeg);base64,([A-Za-z0-9+/=]+)$/);
    if(!match)return res.status(400).json({error:"Payment receipt must be a PDF, PNG or JPG."});
    const bytes=Buffer.from(match[2],"base64");if(!bytes.length||bytes.length>5*1024*1024)return res.status(400).json({error:"Payment receipt must be 5 MB or smaller."});
    const ext=match[1]==="application/pdf"?"pdf":match[1]==="image/png"?"png":"jpg";
    payment_receipt_key="certificates/external-payments/"+crypto.randomUUID()+"."+ext;
    payment_receipt_name=receiptName.replace(/[^a-zA-Z0-9._ -]/g,"").slice(0,160)||"payment-receipt."+ext;
    const {error:uploadError}=await db.storage.from("stc-private-files").upload(payment_receipt_key,bytes,{contentType:match[1],upsert:false});
    if(uploadError)return sendError(res,uploadError,400);
  }
  const certificate_number="STC-CERT-EXT-"+new Date().getFullYear()+"-"+crypto.randomUUID().replace(/-/g,"").slice(0,10).toUpperCase();
  const {data,error}=await db.from("stc_certificates").insert({
    user_id:null,recipient_name,recipient_email,recipient_organisation:recipient_organisation||null,
    enrollment_id:null,project_id:null,certificate_number,programme,certificate_title,description,
    grade:null,certificate_type:"external",service_name:"External certificate design and issuance",
    period_start_date:null,period_end_date:null,issued_at:new Date().toISOString(),signer_name:sig.signer_name,
    signer_title:sig.signer_title,signature_key:sig.signature_key,template_key:clean(req.body?.template_key)||"classic-navy",
    certificate_file_key:null,certificate_file_name:null,certificate_file_type:null,created_by:req.user.id,
    status:"draft",payment_status:"pending",payment_amount:amount,payment_currency:currency,
    payment_reference:payment_reference||null,payment_receipt_key,payment_receipt_name
  }).select("*").single();
  if(error){if(payment_receipt_key)await db.storage.from("stc-private-files").remove([payment_receipt_key]);return sendError(res,error,400);}
  await audit(req.user,"register_external_certificate","certificates",data.id,{certificate_number,recipient_email,amount,currency});
  res.status(201).json({certificate:data,message:"External certificate order registered. It will become verifiable only after payment is confirmed and the certificate is issued."});
});
app.post("/api/admin/external-certificates/:id/confirm-payment", requireStaff, async (req,res) => {
  if(req.staffRole!=="super_admin")return res.status(403).json({error:"Only the Super Admin can confirm external certificate payments."});
  const id=Number(req.params.id), reference=clean(req.body?.payment_reference);
  if(!Number.isSafeInteger(id)||id<1||!reference||reference.length>120)return res.status(400).json({error:"Enter the valid payment reference before confirming payment."});
  const {data:cert}=await db.from("stc_certificates").select("id,certificate_number,status,payment_status,payment_reference,recipient_email").eq("id",id).eq("certificate_type","external").maybeSingle();
  if(!cert)return res.status(404).json({error:"External certificate order not found."});
  if(cert.status==="revoked")return res.status(409).json({error:"A revoked certificate order cannot be issued."});
  if(cert.payment_status==="paid"&&cert.status==="issued")return res.status(409).json({error:"Payment has already been confirmed and certificate issued."});
  const {data,error}=await db.from("stc_certificates").update({payment_status:"paid",payment_reference:reference,payment_verified_by:req.user.id,payment_verified_at:new Date().toISOString(),status:"issued",issued_at:new Date().toISOString()}).eq("id",id).eq("certificate_type","external").select("*").single();
  if(error)return sendError(res,error,400);
  await audit(req.user,"confirm_external_certificate_payment","certificates",id,{certificate_number:cert.certificate_number,payment_reference:reference});
  try{await sendStcEmail({to:cert.recipient_email,subject:"Your certificate has been issued - Stanley Tech Connect",text:"Your certificate "+cert.certificate_number+" has been issued by Stanley Tech Connect. You can verify it at "+(STC_PUBLIC_URL||"https://stc-staging.onrender.com")+"/?verify="+encodeURIComponent(cert.certificate_number)+". Thank you."});}catch(e){console.error("External certificate email failed:",e.message);}
  res.json({certificate:data,message:"Payment confirmed and external certificate issued."});
});
app.post("/api/admin/awards", requireStaff, async (req,res) => {
  if(req.staffRole!=="super_admin")return res.status(403).json({error:"Only the CEO administrator can issue official awards."});
  const user_id=clean(req.body?.user_id), award_title=clean(req.body?.award_title), award_type=clean(req.body?.award_type)||"Achievement", description=clean(req.body?.description), award_level=clean(req.body?.award_level)||"Standard", award_scope=clean(req.body?.award_scope)||"Individual", award_period=clean(req.body?.award_period), achievement_date=clean(req.body?.achievement_date), recipient_role=clean(req.body?.recipient_role), award_year=Number(req.body?.award_year)||new Date().getFullYear(), award_criteria=clean(req.body?.award_criteria);
  if(!user_id||!award_title||award_title.length>180||award_type.length>100||description.length>2000||award_level.length>60||award_scope.length>60||award_period.length>100||recipient_role.length>80||award_criteria.length>1500||!Number.isInteger(award_year)||award_year<2020||award_year>2100)return res.status(400).json({error:"Check the recipient, award details and award year."}); if(achievement_date&&!/^\d{4}-\d{2}-\d{2}$/.test(achievement_date))return res.status(400).json({error:"Achievement date must be YYYY-MM-DD."});
  const {data:p}=await db.from("stc_profiles").select("full_name").eq("user_id",user_id).maybeSingle();
  const {data:sig}=await db.from("stc_brand_signatures").select("signer_name,signer_title,signature_key").eq("id",1).maybeSingle();
  if(!p?.full_name)return res.status(400).json({error:"Recipient profile name is missing."});
  if(!sig?.signature_key)return res.status(409).json({error:"Save the CEO electronic signature first."});
  const award_number="STC-AWD-"+new Date().getFullYear()+"-"+crypto.randomUUID().replace(/-/g,"").slice(0,10).toUpperCase();
  const {data,error}=await db.from("stc_awards").insert({user_id,recipient_name:p.full_name,award_title,award_type,description,award_level,award_scope,award_period,achievement_date:achievement_date||null,recipient_role,award_year,award_criteria,award_number,signer_name:sig?.signer_name||null,signer_title:sig?.signer_title||null,signature_key:sig?.signature_key||null,created_by:req.user.id,status:"issued",issued_at:new Date().toISOString()}).select("*").single();
  if(error)return sendError(res,error,400);
  await db.from("stc_notifications").insert({user_id,title:"You have received an STC award",body:"Congratulations! "+award_title+" has been added to your STC credentials."});
  await audit(req.user,"issue_award","awards",data.id,{award_number});
  res.status(201).json({award:data,message:"Award issued successfully."});
});
app.get("/api/public/awards/:number", async (req,res)=>{ const number=clean(req.params.number); const {data,error}=await db.from("stc_awards").select("award_number,award_title,award_type,award_level,award_scope,award_period,achievement_date,recipient_role,award_year,award_criteria,description,recipient_name,issued_at,status,signer_name,signer_title").eq("award_number",number).maybeSingle(); if(error)return sendError(res,error,500); if(!data||data.status!=="issued")return res.status(404).json({error:"No active STC award matches that number."}); res.json({award:data,verified:true}); });
app.get("/api/public/certificates/:number", async (req,res)=>{
  const number=clean(req.params.number);
  const {data,error}=await db.from("stc_certificates").select("certificate_number,recipient_name,programme,certificate_title,description,certificate_type,service_name,period_start_date,period_end_date,issued_at,status,signer_name,signer_title").eq("certificate_number",number).maybeSingle();
  if(error)return sendError(res,error,500);
  if(!data||data.status!=="issued")return res.status(404).json({error:"No active STC certificate matches that number."});
  res.json({certificate:data,verified:true});
});

app.get("/api/admin/certificates", requireStaff, async (req,res) => {
  if (!(await staffCan(req,"certificates","read"))) return res.status(403).json({error:"Your role cannot view certificates."});
  const [records,total,issued,draft,revoked]=await Promise.all([
    db.from("stc_certificates").select("*").order("created_at",{ascending:false}).limit(500),
    db.from("stc_certificates").select("id",{count:"exact",head:true}),
    db.from("stc_certificates").select("id",{count:"exact",head:true}).eq("status","issued"),
    db.from("stc_certificates").select("id",{count:"exact",head:true}).eq("status","draft"),
    db.from("stc_certificates").select("id",{count:"exact",head:true}).eq("status","revoked")
  ]);
  const error=[records,total,issued,draft,revoked].find(x=>x.error)?.error;
  if(error)return sendError(res,error,500);
  const signedRecords=await Promise.all((records.data||[]).map(async item=>({
    ...item,signature_key:undefined,certificate_file_key:undefined,
    signature_url:item.signature_key?(await db.storage.from("stc-private-files").createSignedUrl(item.signature_key,600)).data?.signedUrl||null:null,
    certificate_file_url:item.certificate_file_key?(await db.storage.from("stc-private-files").createSignedUrl(item.certificate_file_key,600)).data?.signedUrl||null:null
  })));
  res.json({items:signedRecords,total:total.count||0,counts:{total:total.count||0,issued:issued.count||0,draft:draft.count||0,revoked:revoked.count||0},limit:500});
});

const adminTables = {
  enrollments: "stc_training_enrollments", enquiries: "stc_enquiries", projects: "stc_projects", quotes: "stc_quotes",
  invoices: "stc_invoices", payments: "stc_payments", tickets: "stc_tickets",
  services: "stc_services", posts: "stc_posts", portfolio: "stc_portfolio",
  media: "stc_media", profiles: "stc_profiles", staff: "stc_staff_roles",
  certificates: "stc_certificates", awards: "stc_awards"
};

app.get("/api/admin/profiles", requireStaff, async (req,res) => {
  if (!(await staffCan(req,"profiles","read"))) return res.status(403).json({error:"Your staff role cannot view user profiles."});
  const q = clean(req.query?.q).slice(0,120);
  const type = ["student","client","unclassified"].includes(clean(req.query?.type)) ? clean(req.query.type) : "";
  const completion = ["complete","incomplete"].includes(clean(req.query?.completion)) ? clean(req.query.completion) : "";
  try {
    const values = [];
    const where = [];
    if (q) {
      values.push("%"+q+"%");
      const n = values.length;
      where.push("(u.email ILIKE $"+n+" OR u.name ILIKE $"+n+" OR p.full_name ILIKE $"+n+" OR p.phone ILIKE $"+n+" OR p.student_number ILIKE $"+n+")");
    }
    if (type === "unclassified") where.push("p.account_type IS NULL");
    else if (type) { values.push(type); where.push("p.account_type = $"+values.length); }
    if (completion === "complete") where.push("(NULLIF(BTRIM(p.full_name),'') IS NOT NULL AND NULLIF(BTRIM(p.phone),'') IS NOT NULL AND p.account_type IS NOT NULL)");
    else if (completion === "incomplete") where.push("(p.user_id IS NULL OR NULLIF(BTRIM(p.full_name),'') IS NULL OR NULLIF(BTRIM(p.phone),'') IS NULL OR p.account_type IS NULL)");
    const sql = `
      SELECT u.id AS user_id,
        COALESCE(NULLIF(p.full_name,''), NULLIF(u.name,''), u.email) AS full_name,
        u.email, COALESCE(p.account_type,'unclassified') AS account_type,
        p.phone, p.company, p.institution, p.department, p.study_level, p.student_number,
        u."emailVerified" AS email_verified, u."createdAt" AS created_at,
        sr.role AS staff_role, sr.is_active AS staff_active, (p.user_id IS NOT NULL) AS has_profile,
        COALESCE(ac.status,'active') AS account_status, ac.reason AS status_reason,
        (NULLIF(BTRIM(p.full_name),'') IS NOT NULL AND NULLIF(BTRIM(p.phone),'') IS NOT NULL AND p.account_type IS NOT NULL) AS profile_complete
      FROM auth."user" u
      LEFT JOIN public.stc_profiles p ON p.user_id = u.id
      LEFT JOIN public.stc_staff_roles sr ON sr.user_id = u.id
      LEFT JOIN public.stc_account_controls ac ON ac.user_id = u.id::text
      ${where.length ? "WHERE "+where.join(" AND ") : ""}
      ORDER BY u."createdAt" DESC NULLS LAST
      LIMIT 500
    `;
    const result = await authDatabasePool.query(sql, values);
    const items = result.rows.map(row => ({...row, email_verified:Boolean(row.email_verified), profile_complete:Boolean(row.profile_complete), staff_active:row.staff_active === null ? null : Boolean(row.staff_active)}));
    items.push(...(await authDatabasePool.query("SELECT id,id AS user_id,full_name,COALESCE(email,'') AS email,COALESCE(account_type,'unclassified') AS account_type,phone,company,institution,department,study_level,student_number,FALSE AS email_verified,created_at,NULL::text AS staff_role,NULL::boolean AS staff_active,TRUE AS has_profile,'record_only'::text AS account_status,NULL::text AS status_reason,(NULLIF(BTRIM(full_name),'') IS NOT NULL AND account_type IS NOT NULL) AS profile_complete FROM public.stc_directory_records WHERE record_type='profile'")).rows);
    res.json({items, total:items.length, limit:500});
  } catch (error) {
    return sendError(res,error,500);
  }
});
app.get("/api/admin/students", requireStaff, async (req,res) => {
  if (!(await staffCan(req,"students","read"))) return res.status(403).json({error:"Your staff role cannot access student records."});
  try {
    const result=await authDatabasePool.query(`
      SELECT p.user_id,p.full_name,p.phone,p.institution,p.department,p.study_level,p.student_number,
        u.email,u."emailVerified" AS email_verified,u."createdAt" AS created_at
      FROM public.stc_profiles p JOIN auth."user" u ON u.id=p.user_id
      WHERE p.account_type='student' ORDER BY p.full_name ASC LIMIT 500
    `);
    result.rows.push(...(await authDatabasePool.query("SELECT id,user_id,full_name,phone,institution,department,study_level,student_number,email,created_at,0::int AS training_count,0::int AS completed_projects_count,'Record only'::text AS login_status FROM public.stc_directory_records WHERE record_type='student'")).rows);
    const ids=result.rows.map(p=>p.user_id).filter(Boolean);
    const [enrollments,projects]=await Promise.all([
      ids.length?db.from("stc_training_enrollments").select("id,user_id,course_name,status,created_at").in("user_id",ids):Promise.resolve({data:[],error:null}),
      ids.length?db.from("stc_projects").select("id,client_user_id,status").in("client_user_id",ids).eq("status","completed"):Promise.resolve({data:[],error:null})
    ]);
    if(enrollments.error||projects.error)return sendError(res,enrollments.error||projects.error,500);
    res.json({items:result.rows.map(p=>({...p,training_count:(enrollments.data||[]).filter(e=>e.user_id===p.user_id).length,completed_projects_count:(projects.data||[]).filter(x=>x.client_user_id===p.user_id).length}))});
  } catch(error){return sendError(res,error,500);}
});
app.get("/api/admin/students/accounts", requireStaff, async (req,res) => {
  if (!(await staffCan(req,"students","create"))) return res.status(403).json({error:"Your staff role cannot add students."});
  const q="%"+clean(req.query.q)+"%";
  try{
    const result=await authDatabasePool.query(`
      SELECT u.id AS user_id,u.name,u.email,p.account_type
      FROM auth."user" u LEFT JOIN public.stc_profiles p ON p.user_id=u.id
      WHERE (u.name ILIKE $1 OR u.email ILIKE $1 OR p.full_name ILIKE $1)
        AND (p.user_id IS NULL OR p.account_type IS NULL)
      ORDER BY u."createdAt" DESC LIMIT 12
    `,[q]);
    res.json({accounts:result.rows});
  }catch(error){return sendError(res,error,500);}
});
app.get("/api/admin/students/activity", requireStaff, async (req,res)=>{
  if(!(await staffCan(req,"students","read")))return res.status(403).json({error:"Your staff role cannot view student activity."});
  try{
    const result=await authDatabasePool.query("SELECT id,actor,action,entity_id,details,created_at FROM public.stc_audit_logs WHERE entity='students' ORDER BY created_at DESC LIMIT 30");
    res.json({items:result.rows});
  }catch(error){return sendError(res,error,500);}
});
app.get("/api/admin/clients", requireStaff, async (req,res) => {
  if (!(await staffCan(req,"clients","read"))) return res.status(403).json({error:"Your staff role cannot access client records."});
  try {
    const result=await authDatabasePool.query(`
      SELECT p.user_id,p.full_name,p.company,p.phone,u.email,u."createdAt" AS created_at
      FROM public.stc_profiles p JOIN auth."user" u ON u.id=p.user_id
      WHERE p.account_type='client' ORDER BY p.full_name NULLS LAST LIMIT 500
    `);
    result.rows.push(...(await authDatabasePool.query("SELECT id,user_id,full_name,company,phone,email,created_at,0::int AS project_count,0::int AS invoice_count,0::int AS open_invoice_count,'Record only'::text AS login_status FROM public.stc_directory_records WHERE record_type='client'")).rows);
    const ids=result.rows.map(p=>p.user_id).filter(Boolean);
    const [projects,invoices]=await Promise.all([
      ids.length?db.from("stc_projects").select("id,client_user_id").in("client_user_id",ids):Promise.resolve({data:[],error:null}),
      ids.length?db.from("stc_invoices").select("id,client_user_id,status").in("client_user_id",ids):Promise.resolve({data:[],error:null})
    ]);
    if(projects.error)return sendError(res,projects.error,500);
    if(invoices.error)return sendError(res,invoices.error,500);
    res.json({items:result.rows.map(p=>({...p,project_count:(projects.data||[]).filter(x=>x.client_user_id===p.user_id).length,invoice_count:(invoices.data||[]).filter(x=>x.client_user_id===p.user_id).length,open_invoice_count:(invoices.data||[]).filter(x=>x.client_user_id===p.user_id&&!["paid","cancelled"].includes(String(x.status||"").toLowerCase())).length}))});
  } catch(error){return sendError(res,error,500);}
});
app.get("/api/admin/staff", requireStaff, async (req,res) => {
  if (req.staffRole !== "super_admin") return res.status(403).json({error:"Only the CEO administrator can view the staff directory."});
  const {data:roles,error}=await db.from("stc_staff_roles").select("user_id,role,is_active").order("role");
  if(error)return sendError(res,error,500);
  const ids=(roles||[]).map(item=>item.user_id);
  const {data:profiles, error:profileError}=ids.length
    ? await db.from("stc_profiles").select("user_id,full_name,phone,department,account_type").in("user_id",ids)
    : {data:[],error:null};
  if(profileError)return sendError(res,profileError,500);
  const byUser=new Map((profiles||[]).map(profile=>[profile.user_id,profile]));
  const items=(roles||[]).map(item=>{
    const profile=byUser.get(item.user_id)||{};
    return {
      full_name:profile.full_name||"Profile not completed",
      phone:profile.phone||"",
      department:profile.department||"",
      role:item.role,
      is_active:item.is_active,
      user_id:item.user_id,
      account_type:profile.account_type||""
    };
  });
  res.json({items});
});
app.get("/api/admin/profiles/accounts", requireStaff, async (req,res) => {
  if (!(await staffCan(req,"profiles","create"))) return res.status(403).json({error:"Your staff role cannot search accounts for profile creation."});
  const term=clean(req.query?.q);
  if(term.length>120)return res.status(400).json({error:"Search text is too long."});
  if(term.length>120)return res.status(400).json({error:"Search text is too long."});
  try{
    const pattern="%"+term+"%";
    const result=await authDatabasePool.query('SELECT u.id,u.email,u.name,p.full_name,p.account_type FROM auth."user" u LEFT JOIN public.stc_profiles p ON p.user_id=u.id WHERE (u.email ILIKE $1 OR u.name ILIKE $1 OR p.full_name ILIKE $1) AND (p.user_id IS NULL OR p.account_type IS NULL) ORDER BY COALESCE(NULLIF(p.full_name, \'\'),u.name),u.email LIMIT 200',[pattern]);
    return res.json({accounts:result.rows.map(row=>({user_id:row.id,name:row.full_name||row.name||"Name not provided",email:row.email,account_type:row.account_type||"Profile incomplete"}))});
  }catch(error){return sendError(res,error,500);}
});
app.get("/api/admin/staff/accounts", requireStaff, async (req, res) => {
  if (req.staffRole !== "super_admin") return res.status(403).json({ error: "Only the CEO administrator can search accounts." });
  const term = clean(req.query?.q);
  if (term.length < 2) return res.json({ accounts: [] });
  if (term.length > 120) return res.status(400).json({ error: "Search text is too long." });
  try {
    const pattern = "%" + term + "%";
    const result = await authDatabasePool.query(
      'SELECT u.id, u.email, u.name, p.full_name, p.account_type, p.department FROM auth."user" u LEFT JOIN public.stc_profiles p ON p.user_id = u.id WHERE u.email ILIKE $1 OR u.name ILIKE $1 OR p.full_name ILIKE $1 ORDER BY COALESCE(NULLIF(p.full_name, \'\'), u.name), u.email LIMIT 12',
      [pattern]
    );
    res.json({ accounts: result.rows.map(row => ({
      user_id: row.id,
      name: row.full_name || row.name || "Name not provided",
      email: row.email,
      account_type: row.account_type || "profile incomplete",
      department: row.department || ""
    })) });
  } catch (error) {
    return sendError(res, error, 500);
  }
});

app.get("/api/staff/my-permissions", requireStaff, async (req,res) => {
  if(req.staffRole==="super_admin") return res.json({resources:permissionResources,permissions:Object.fromEntries(permissionResources.map(key=>[key,{read:true,create:true,update:true,delete:true}]))});
  const [{data,error},{data:roleDef}]=await Promise.all([db.from("stc_role_permissions").select("resource_key,can_create,can_read,can_update,can_delete").eq("role_key",req.staffRole),db.from("stc_staff_role_definitions").select("label").eq("role_key",req.staffRole).maybeSingle()]);
  if(error)return sendError(res,error,500);
  const permissions=Object.fromEntries((data||[]).map(row=>[row.resource_key,{read:row.can_read,create:row.can_create,update:row.can_update,delete:row.can_delete}]));
  res.json({role_label:roleDef?.label||req.staffRole,resources:permissionResources.filter(key=>permissions[key]?.read),permissions});
});
app.get("/api/admin/staff/permissions", requireStaff, async (req, res) => {
  if (req.staffRole !== "super_admin") return res.status(403).json({ error: "Only the CEO administrator can manage staff permissions." });
  const [rolesResult, permissionsResult] = await Promise.all([
    db.from("stc_staff_role_definitions").select("role_key,label,description,is_system,created_at,updated_at").order("label"),
    db.from("stc_role_permissions").select("role_key,resource_key,can_create,can_read,can_update,can_delete").order("resource_key")
  ]);
  if (rolesResult.error) return sendError(res, rolesResult.error, 500);
  if (permissionsResult.error) return sendError(res, permissionsResult.error, 500);
  res.json({ roles: rolesResult.data || [], resources: permissionResources, capabilities: permissionCapabilities, permissions: permissionsResult.data || [] });
});
app.post("/api/admin/staff/roles", requireStaff, async (req,res) => {
  if (req.staffRole !== "super_admin") return res.status(403).json({error:"Only Super Admin can create staff roles."});
  const role_key=clean(req.body?.role_key).toLowerCase().replace(/[^a-z0-9_]/g,"_");
  const label=clean(req.body?.label), description=clean(req.body?.description);
  if (!/^[a-z][a-z0-9_]{1,39}$/.test(role_key) || !label || label.length>80) return res.status(400).json({error:"Enter a valid role key and display name."});
  const {data,error}=await db.from("stc_staff_role_definitions").insert({role_key,label,description,is_system:false}).select().single();
  if(error)return sendError(res,error,400);
  const rows=permissionResources.map(resource_key=>({role_key,resource_key,can_create:false,can_read:false,can_update:false,can_delete:false}));
  const seeded=await db.from("stc_role_permissions").insert(rows);
  if(seeded.error){await db.from("stc_staff_role_definitions").delete().eq("role_key",role_key);return sendError(res,seeded.error,500);}
  await audit(req.user,"create_staff_role","staff",role_key,{label});
  res.status(201).json({item:data});
});
app.patch("/api/admin/staff/roles/:roleKey", requireStaff, async (req,res) => {
  if (req.staffRole !== "super_admin") return res.status(403).json({error:"Only Super Admin can edit staff roles."});
  const roleKey=clean(req.params.roleKey), payload={};
  if(typeof req.body?.label==="string" && clean(req.body.label)) payload.label=clean(req.body.label).slice(0,80);
  if(typeof req.body?.description==="string") payload.description=clean(req.body.description).slice(0,500);
  if(!Object.keys(payload).length)return res.status(400).json({error:"Supply a role name or description."});
  payload.updated_at=new Date().toISOString();
  const {data,error}=await db.from("stc_staff_role_definitions").update(payload).eq("role_key",roleKey).select().maybeSingle();
  if(error)return sendError(res,error,400);
  if(!data)return res.status(404).json({error:"Staff role not found."});
  await audit(req.user,"update_staff_role_definition","staff",roleKey,payload);
  res.json({item:data});
});
app.delete("/api/admin/staff/roles/:roleKey", requireStaff, async (req,res) => {
  if (req.staffRole !== "super_admin") return res.status(403).json({error:"Only Super Admin can delete staff roles."});
  const roleKey=clean(req.params.roleKey);
  const {data:role,error:roleError}=await db.from("stc_staff_role_definitions").select("role_key,is_system").eq("role_key",roleKey).maybeSingle();
  if(roleError)return sendError(res,roleError,500);
  if(!role)return res.status(404).json({error:"Staff role not found."});
  if(role.is_system)return res.status(409).json({error:"Built-in roles cannot be deleted. You can rename them and change their permissions."});
  const assigned=await db.from("stc_staff_roles").select("user_id",{count:"exact",head:true}).eq("role",roleKey);
  if(assigned.error)return sendError(res,assigned.error,500);
  if(assigned.count)return res.status(409).json({error:"This role is assigned to "+assigned.count+" staff member(s). Reassign them before deleting it."});
  const {error}=await db.from("stc_staff_role_definitions").delete().eq("role_key",roleKey);
  if(error)return sendError(res,error,400);
  await audit(req.user,"delete_staff_role","staff",roleKey,{});
  res.json({message:"Role deleted."});
});
app.put("/api/admin/staff/permissions", requireStaff, async (req,res) => {
  if (req.staffRole !== "super_admin") return res.status(403).json({error:"Only Super Admin can change staff permissions."});
  const roleKey=clean(req.body?.role_key);
  const changes=Array.isArray(req.body?.permissions)?req.body.permissions:[];
  if(!roleKey||!changes.length||changes.length>permissionResources.length)return res.status(400).json({error:"Select a role and provide its permission settings."});
  const roleCheck=await db.from("stc_staff_role_definitions").select("role_key").eq("role_key",roleKey).maybeSingle();
  if(roleCheck.error)return sendError(res,roleCheck.error,500);
  if(!roleCheck.data)return res.status(404).json({error:"Staff role not found."});
  const allowed=new Set(permissionResources);
  const rows=[];
  for(const item of changes){
    if(!allowed.has(item.resource_key))return res.status(400).json({error:"Unknown management area."});
    const supported=permissionCapabilities[item.resource_key]||{};
    for(const action of ["create","read","update","delete"]) if(item["can_"+action] && !supported[action]) return res.status(400).json({error:"The "+action.toUpperCase()+" action is not currently supported for "+item.resource_key+"."});
    rows.push({role_key:roleKey,resource_key:item.resource_key,can_create:Boolean(item.can_create),can_read:Boolean(item.can_read),can_update:Boolean(item.can_update),can_delete:Boolean(item.can_delete),updated_at:new Date().toISOString()});
  }
  const {error}=await db.from("stc_role_permissions").upsert(rows,{onConflict:"role_key,resource_key"});
  if(error)return sendError(res,error,400);
  await audit(req.user,"update_staff_permissions","staff",roleKey,{resources:rows.length});
  res.json({message:"Permissions saved.",updated:rows.length});
});
app.get("/api/admin/staff/activity", requireStaff, async (req, res) => {
  if (req.staffRole !== "super_admin") return res.status(403).json({ error: "Only the CEO administrator can view staff activity." });
  const { data, error } = await db.from("stc_audit_logs")
    .select("actor,action,entity,entity_id,created_at,details")
    .eq("entity", "staff").order("created_at", { ascending: false }).limit(30);
  if (error) return sendError(res, error, 500);
  res.json({ items: data || [] });
});

app.get("/api/admin/profiles/activity", requireStaff, async (req,res) => {
  if (!(await staffCan(req,"profiles","read"))) return res.status(403).json({error:"Your staff role cannot view profile activity."});
  const {data,error}=await db.from("stc_audit_logs").select("actor,action,entity_id,created_at,details").eq("entity","profiles").order("created_at",{ascending:false}).limit(30);
  if(error)return sendError(res,error,500);
  res.json({items:data||[]});
});
app.get("/api/admin/clients/:id/details", requireStaff, async (req,res) => {
  if (!(await staffCan(req,"clients","read"))) return res.status(403).json({error:"Your staff role cannot view client details."});
  const id=clean(req.params.id);
  const directoryDelete=await authDatabasePool.query("DELETE FROM public.stc_directory_records WHERE id=$1 AND record_type='client' AND user_id IS NULL RETURNING id",[id]);
  if(directoryDelete.rowCount){await audit(req.user,"delete","clients",id,{record_only:true});return res.json({message:"Standalone client record deleted."});}
  if(!/^[0-9a-f-]{36}$/i.test(id))return res.status(400).json({error:"Invalid client account ID."});
  try {
    const [profile,projects,invoices,tickets,activity,communications,documents]=await Promise.all([
      authDatabasePool.query('SELECT p.*,u.email,u."emailVerified" AS email_verified,u."createdAt" AS registered_at,COALESCE(ac.status,\'active\') AS account_status,ac.reason AS status_reason FROM public.stc_profiles p JOIN auth."user" u ON u.id=p.user_id LEFT JOIN public.stc_account_controls ac ON ac.user_id=p.user_id WHERE p.user_id=$1 AND p.account_type=\'client\'',[id]),
      authDatabasePool.query("SELECT id,title,service,status,progress,start_date,due_date,created_at FROM public.stc_projects WHERE client_user_id=$1 ORDER BY created_at DESC LIMIT 100",[id]),
      authDatabasePool.query("SELECT id,reference,description,amount,currency,status,due_date,created_at FROM public.stc_invoices WHERE client_user_id=$1 ORDER BY created_at DESC LIMIT 100",[id]),
      authDatabasePool.query("SELECT id,subject,status,priority,created_at FROM public.stc_tickets WHERE client_user_id=$1 ORDER BY created_at DESC LIMIT 100",[id]),
      authDatabasePool.query("SELECT action,details,created_at FROM public.stc_audit_logs WHERE entity='clients' AND entity_id=$1 ORDER BY created_at DESC LIMIT 30",[id]),
      authDatabasePool.query("SELECT id,interaction_type,subject,body,created_at FROM public.stc_client_interactions WHERE client_user_id=$1 ORDER BY created_at DESC LIMIT 100",[id]),
      authDatabasePool.query("SELECT id,title,document_url,document_type,notes,created_at FROM public.stc_client_documents WHERE client_user_id=$1 ORDER BY created_at DESC LIMIT 100",[id])
    ]);
    if(!profile.rowCount)return res.status(404).json({error:"Client not found."});
    res.json({client:profile.rows[0],projects:projects.rows,invoices:invoices.rows,tickets:tickets.rows,activity:activity.rows,communications:communications.rows,documents:documents.rows});
  } catch(error){return sendError(res,error,500);}
});
app.post("/api/admin/clients/:id/interactions", requireStaff, async (req,res) => {
  if (!(await staffCan(req,"clients","update"))) return res.status(403).json({error:"Your staff role cannot add client communications."});
  const id=clean(req.params.id),type=clean(req.body?.interaction_type)||"note",subject=clean(req.body?.subject),body=clean(req.body?.body);
  if(!["note","email","call","meeting","message"].includes(type)||!subject||!body||subject.length>160||body.length>5000)return res.status(400).json({error:"Enter a valid communication type, subject and note (maximum 5,000 characters)."});
  try{const result=await authDatabasePool.query("INSERT INTO public.stc_client_interactions(client_user_id,interaction_type,subject,body,created_by) VALUES($1,$2,$3,$4,$5) RETURNING *",[id,type,subject,body,req.user.id]);await audit(req.user,"create","clients",id,{interaction_type:type,subject});res.status(201).json({item:result.rows[0]});}
  catch(error){return sendError(res,error,400);}
});
app.post("/api/admin/clients/:id/documents", requireStaff, async (req,res) => {
  if (!(await staffCan(req,"clients","update"))) return res.status(403).json({error:"Your staff role cannot add client documents."});
  const id=clean(req.params.id),title=clean(req.body?.title),url=clean(req.body?.document_url),type=clean(req.body?.document_type),notes=clean(req.body?.notes);
  if(!title||title.length>160||!/^https:\/\//i.test(url)||url.length>2048||type.length>80||notes.length>1000)return res.status(400).json({error:"Enter a document title and a valid secure HTTPS file URL."});
  try{const result=await authDatabasePool.query("INSERT INTO public.stc_client_documents(client_user_id,title,document_url,document_type,notes,uploaded_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING *",[id,title,url,type||null,notes||null,req.user.id]);await audit(req.user,"document_added","clients",id,{title});res.status(201).json({item:result.rows[0]});}
  catch(error){return sendError(res,error,400);}
});
app.get("/api/admin/clients/accounts", requireStaff, async (req,res) => {
  if (!(await staffCan(req,"clients","create"))) return res.status(403).json({error:"Your staff role cannot add clients."});
  const term=clean(req.query?.q);
  if(term.length>120)return res.status(400).json({error:"Search text is too long."});
  try {
    const result=await authDatabasePool.query('SELECT u.id AS user_id,u.email,u.name,p.full_name,p.account_type FROM auth."user" u LEFT JOIN public.stc_profiles p ON p.user_id=u.id WHERE (u.email ILIKE $1 OR u.name ILIKE $1 OR p.full_name ILIKE $1) AND (p.user_id IS NULL OR p.account_type IS NULL) ORDER BY u."createdAt" DESC LIMIT 12',["%"+term+"%"]);
    res.json({accounts:result.rows.map(row=>({user_id:row.user_id,name:row.full_name||row.name||"Name not provided",email:row.email,account_type:row.account_type||"Profile incomplete"}))});
  } catch(error){return sendError(res,error,500);}
});
app.post("/api/admin/clients", requireStaff, async (req,res) => {
  if (!(await staffCan(req,"clients","create"))) return res.status(403).json({error:"Your staff role cannot add clients."});
  const userId=clean(req.body?.user_id),fullName=clean(req.body?.full_name),company=clean(req.body?.company),phone=clean(req.body?.phone);
  if(!/^[0-9a-f-]{36}$/i.test(userId)||!fullName)return res.status(400).json({error:"Select an account and enter the client's contact name."});
  if(fullName.length>120||company.length>160||phone.length>40)return res.status(400).json({error:"One or more client fields exceed the allowed length."});
  try {
    const account=await authDatabasePool.query('SELECT id FROM auth."user" WHERE id=$1',[userId]);
    if(!account.rowCount)return res.status(404).json({error:"STC login account not found."});
    const result=await authDatabasePool.query("INSERT INTO public.stc_profiles (user_id,full_name,phone,company,account_type) VALUES ($1,$2,$3,$4,'client') ON CONFLICT (user_id) DO NOTHING RETURNING user_id,full_name,phone,company,account_type",[userId,fullName,phone||null,company||null]);
    if(!result.rowCount)return res.status(409).json({error:"This account already has a profile. Review it in User Profiles first."});
    await audit(req.user,"create","clients",userId,{company});
    return res.status(201).json({item:result.rows[0]});
  } catch(error){return sendError(res,error,400);}
});
app.patch("/api/admin/clients/:id", requireStaff, async (req,res) => {
  if (!(await staffCan(req,"clients","update"))) return res.status(403).json({error:"Your staff role cannot edit client records."});
  const id=clean(req.params.id),fullName=clean(req.body?.full_name),phone=clean(req.body?.phone),company=clean(req.body?.company);
  if(!/^[0-9a-f-]{36}$/i.test(id)||!fullName)return res.status(400).json({error:"Enter a valid client account and contact name."});
  if(fullName.length>120||company.length>160||phone.length>40)return res.status(400).json({error:"One or more client fields exceed the allowed length."});
  try {
    const standalone=await authDatabasePool.query("UPDATE public.stc_directory_records SET full_name=$1,phone=$2,company=$3,updated_at=NOW() WHERE id=$4 AND record_type='client' AND user_id IS NULL RETURNING *",[fullName,phone||null,company||null,id]);
    if(standalone.rowCount){await audit(req.user,"update","clients",id,{record_only:true});return res.json({item:standalone.rows[0]});}
    const result=await authDatabasePool.query("UPDATE public.stc_profiles SET full_name=$1,phone=$2,company=$3,updated_at=NOW() WHERE user_id=$4 AND account_type='client' RETURNING user_id,full_name,phone,company,account_type",[fullName,phone||null,company||null,id]);
    if(!result.rowCount)return res.status(404).json({error:"Client record not found."});
    await audit(req.user,"update","clients",id,{});
    return res.json({item:result.rows[0]});
  } catch(error){return sendError(res,error,400);}
});
app.delete("/api/admin/clients/:id", requireStaff, async (req,res) => {
  if (!(await staffCan(req,"clients","delete"))) return res.status(403).json({error:"Your staff role cannot delete client records."});
  const id=clean(req.params.id);
  if(!/^[0-9a-f-]{36}$/i.test(id))return res.status(400).json({error:"Invalid client account ID."});
  try {
    const standalone=await authDatabasePool.query("DELETE FROM public.stc_directory_records WHERE id=$1 AND record_type='client' AND user_id IS NULL RETURNING id",[id]);
    if(standalone.rowCount){await audit(req.user,"delete","clients",id,{record_only:true});return res.json({message:"Standalone client record deleted."});}
    const refs=await authDatabasePool.query("SELECT (SELECT COUNT(*) FROM public.stc_projects WHERE client_user_id=$1) AS projects,(SELECT COUNT(*) FROM public.stc_invoices WHERE client_user_id=$1) AS invoices",[id]);
    if(Number(refs.rows[0]?.projects||0)+Number(refs.rows[0]?.invoices||0)>0)return res.status(409).json({error:"This client has linked projects or invoices and cannot be deleted."});
    const result=await authDatabasePool.query("DELETE FROM public.stc_profiles WHERE user_id=$1 AND account_type='client' RETURNING user_id",[id]);
    if(!result.rowCount)return res.status(404).json({error:"Client record not found."});
    await audit(req.user,"delete","clients",id,{login_account_retained:true});
    return res.json({message:"Client profile deleted; login account retained."});
  } catch(error){return sendError(res,error,400);}
});
app.get("/api/admin/enrollments/students", requireStaff, async (req,res)=>{
 if(!(await staffCan(req,"enrollments","create")))return res.status(403).json({error:"Your staff role cannot create training enrolments."});
 try{const q=await authDatabasePool.query(`SELECT p.user_id,p.full_name,p.student_number,p.institution,p.department,p.study_level,u.email FROM public.stc_profiles p JOIN auth."user" u ON u.id=p.user_id WHERE p.account_type='student' ORDER BY p.full_name ASC LIMIT 1000`);res.json({items:q.rows});}catch(e){return sendError(res,e,500);}
});
app.get("/api/admin/enrollments", requireStaff, async (req,res)=>{
 if(!(await staffCan(req,"enrollments","read")))return res.status(403).json({error:"Your staff role cannot view training enrolments."});
 try{const q=await authDatabasePool.query(`SELECT e.*,p.full_name AS student_name,p.student_number,u.email FROM public.stc_training_enrollments e LEFT JOIN public.stc_profiles p ON p.user_id=e.user_id LEFT JOIN auth."user" u ON u.id=e.user_id ORDER BY e.created_at DESC LIMIT 500`);res.json({items:q.rows,total:q.rowCount,limit:500});}catch(e){return sendError(res,e,500);}
});
app.get("/api/admin/payments", requireStaff, async (req,res) => {
  if (!(await staffCan(req,"payments","read"))) return res.status(403).json({error:"Finance access is required."});
  try {
    const [rows,summary,methods,monthly,receivables]=await Promise.all([
      authDatabasePool.query(`
        SELECT p.id,p.invoice_id,p.client_user_id,p.reference,p.amount,p.currency,p.method,p.status,
          p.transaction_reference,p.gateway_reference,p.receipt_submitted_at,p.verified_at,
          p.verified_by,p.rejection_reason,p.created_at,
          (p.receipt_key IS NOT NULL) AS has_receipt,
          COALESCE(NULLIF(profile.full_name,''),NULLIF(u.name,''),u.email,'Unknown client') AS client_name,
          u.email AS client_email, invoice.reference AS invoice_reference,
          invoice.due_date AS invoice_due_date
        FROM public.stc_payments p
        LEFT JOIN public.stc_profiles profile ON profile.user_id=p.client_user_id
        LEFT JOIN auth."user" u ON u.id=p.client_user_id
        LEFT JOIN public.stc_invoices invoice ON invoice.id=p.invoice_id
        ORDER BY p.created_at DESC NULLS LAST LIMIT 500
      `),
      authDatabasePool.query(`
        SELECT COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE status='pending_verification')::int AS awaiting_verification,
          COUNT(*) FILTER (WHERE status='success')::int AS successful,
          COUNT(*) FILTER (WHERE status='rejected')::int AS rejected,
          COUNT(*) FILTER (WHERE status='pending')::int AS pending,
          COUNT(*) FILTER (WHERE status='failed')::int AS failed,
          COALESCE(SUM(amount) FILTER (WHERE status='success' AND currency='NGN'),0)::numeric AS confirmed_ngn,
          COALESCE(SUM(amount) FILTER (WHERE status='pending_verification' AND currency='NGN'),0)::numeric AS awaiting_amount_ngn,
          COALESCE(AVG(amount) FILTER (WHERE status='success' AND currency='NGN'),0)::numeric AS average_successful_ngn
        FROM public.stc_payments
      `),
      authDatabasePool.query(`
        SELECT method,currency,COUNT(*)::int AS transactions,
          COALESCE(SUM(amount) FILTER (WHERE status='success'),0)::numeric AS confirmed_amount,
          COUNT(*) FILTER (WHERE status='pending_verification')::int AS awaiting_count
        FROM public.stc_payments GROUP BY method,currency ORDER BY transactions DESC
      `),
      authDatabasePool.query(`
        SELECT TO_CHAR(month_start,'Mon YYYY') AS month,
          COUNT(*)::int AS transactions,
          COALESCE(SUM(amount) FILTER (WHERE status='success' AND currency='NGN'),0)::numeric AS confirmed_ngn
        FROM (
          SELECT DATE_TRUNC('month',created_at) AS month_start,amount,status,currency
          FROM public.stc_payments
          WHERE created_at >= DATE_TRUNC('month',CURRENT_DATE)-INTERVAL '5 months'
        ) payment_months
        GROUP BY month_start ORDER BY month_start
      `),
      authDatabasePool.query(`
        SELECT i.id,i.reference,i.amount,i.currency,i.due_date,i.status,
          COALESCE(NULLIF(profile.full_name,''),NULLIF(u.name,''),u.email,'Unknown client') AS client_name,
          COALESCE(paid.total_paid,0)::numeric AS total_paid,
          GREATEST(COALESCE(i.amount,0)-COALESCE(paid.total_paid,0),0)::numeric AS balance_due
        FROM public.stc_invoices i
        LEFT JOIN public.stc_profiles profile ON profile.user_id=i.client_user_id
        LEFT JOIN auth."user" u ON u.id=i.client_user_id
        LEFT JOIN (SELECT invoice_id,SUM(amount) AS total_paid FROM public.stc_payments WHERE status='success' GROUP BY invoice_id) paid ON paid.invoice_id=i.id
        WHERE GREATEST(COALESCE(i.amount,0)-COALESCE(paid.total_paid,0),0)>0
          AND COALESCE(i.status,'') NOT IN ('cancelled','void')
        ORDER BY i.due_date ASC NULLS FIRST LIMIT 100
      `)
    ]);
    return res.json({items:rows.rows,summary:summary.rows[0]||{},methods:methods.rows,monthly:monthly.rows,receivables:receivables.rows});
  } catch(error){return sendError(res,error,500);}
});
app.get("/api/admin/tickets", requireStaff, async (req,res) => {
  if (!(await staffCan(req,"tickets","read"))) return res.status(403).json({error:"Your staff role cannot view support tickets."});
  try {
    const [rows,summary]=await Promise.all([
      authDatabasePool.query(`
        SELECT t.*, COALESCE(NULLIF(p.full_name,''),NULLIF(u.name,''),u.email,'Unknown client') AS client_name,
          u.email AS client_email, assignee.name AS assignee_name, assignee.email AS assignee_email,
          (SELECT COUNT(*)::int FROM public.stc_messages m WHERE m.ticket_id=t.id AND m.is_internal=FALSE) AS reply_count,
          (SELECT MAX(m.created_at) FROM public.stc_messages m WHERE m.ticket_id=t.id AND m.is_internal=FALSE) AS last_reply_at
        FROM public.stc_tickets t
        LEFT JOIN public.stc_profiles p ON p.user_id=t.client_user_id
        LEFT JOIN auth."user" u ON u.id=t.client_user_id
        LEFT JOIN auth."user" assignee ON assignee.id::text=t.assigned_to
        ORDER BY CASE WHEN t.status IN ('open','in_progress','waiting') THEN 0 ELSE 1 END,
          CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END,
          t.created_at DESC LIMIT 500
      `),
      authDatabasePool.query(`
        SELECT COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE status='open')::int AS open,
          COUNT(*) FILTER (WHERE status='in_progress')::int AS in_progress,
          COUNT(*) FILTER (WHERE status='waiting')::int AS waiting,
          COUNT(*) FILTER (WHERE status='resolved')::int AS resolved,
          COUNT(*) FILTER (WHERE status='closed')::int AS closed,
          COUNT(*) FILTER (WHERE priority IN ('urgent','high') AND status NOT IN ('resolved','closed'))::int AS urgent_high
        FROM public.stc_tickets
      `)
    ]);
    return res.json({items:rows.rows,summary:summary.rows[0]||{}});
  } catch(error){return sendError(res,error,500);}
});
app.get("/api/admin/tickets/:id/messages", requireStaff, async (req,res) => {
  if (!(await staffCan(req,"tickets","read"))) return res.status(403).json({error:"Your staff role cannot view ticket conversations."});
  const id=Number(req.params.id);
  if(!Number.isInteger(id)||id<1)return res.status(400).json({error:"Invalid ticket ID."});
  try {
    const ticket=await authDatabasePool.query("SELECT id FROM public.stc_tickets WHERE id=$1",[id]);
    if(!ticket.rowCount)return res.status(404).json({error:"Ticket not found."});
    const messages=await authDatabasePool.query(`
      SELECT m.id,m.ticket_id,m.sender_user_id,m.message,m.is_internal,m.created_at,
        COALESCE(NULLIF(p.full_name,''),NULLIF(u.name,''),u.email,'STC Staff') AS sender_name,
        u.email AS sender_email
      FROM public.stc_messages m LEFT JOIN public.stc_profiles p ON p.user_id=m.sender_user_id
      LEFT JOIN auth."user" u ON u.id=m.sender_user_id
      WHERE m.ticket_id=$1 ORDER BY m.created_at ASC
    `,[id]);
    return res.json({messages:messages.rows});
  } catch(error){return sendError(res,error,500);}
});
app.post("/api/admin/tickets/:id/messages", requireStaff, async (req,res) => {
  if (!(await staffCan(req,"tickets","update"))) return res.status(403).json({error:"Your staff role cannot reply to support tickets."});
  const id=Number(req.params.id),message=clean(req.body?.message),isInternal=req.body?.is_internal===true;
  if(!Number.isInteger(id)||id<1||!message||message.length>4000)return res.status(400).json({error:"Enter a valid reply (maximum 4,000 characters)."});
  try {
    const ticket=await authDatabasePool.query("SELECT client_user_id,status,subject FROM public.stc_tickets WHERE id=$1",[id]);
    if(!ticket.rowCount)return res.status(404).json({error:"Ticket not found."});
    const inserted=await authDatabasePool.query("INSERT INTO public.stc_messages(ticket_id,sender_user_id,message,is_internal) VALUES($1,$2,$3,$4) RETURNING *",[id,req.user.id,message,isInternal]);
    await authDatabasePool.query("UPDATE public.stc_tickets SET updated_at=NOW(),status=CASE WHEN status IN ('resolved','closed') AND $2=FALSE THEN 'in_progress' ELSE status END WHERE id=$1",[id,isInternal]);
    if(!isInternal&&ticket.rows[0].client_user_id) await db.from("stc_notifications").insert({user_id:ticket.rows[0].client_user_id,title:"Support team replied",body:"There is a new reply to your support ticket: "+ticket.rows[0].subject});
    await audit(req.user,isInternal?"add_internal_ticket_note":"reply_to_ticket","tickets",id,{message_id:inserted.rows[0].id});
    return res.status(201).json({message:isInternal?"Internal note saved.":"Reply sent to the client.",item:inserted.rows[0]});
  } catch(error){return sendError(res,error,400);}
});
app.patch("/api/admin/tickets/:id", requireStaff, async (req,res) => {
  if (!(await staffCan(req,"tickets","update"))) return res.status(403).json({error:"Your staff role cannot update support tickets."});
  const id=Number(req.params.id),status=clean(req.body?.status),priority=clean(req.body?.priority),category=clean(req.body?.category),assignedTo=req.body?.assigned_to===null||req.body?.assigned_to===""?null:clean(req.body?.assigned_to);
  const payload={};
  if(status){if(!["open","in_progress","waiting","resolved","closed"].includes(status))return res.status(400).json({error:"Choose a valid ticket status."});payload.status=status;payload.closed_at=status==="closed"?new Date().toISOString():null;}
  if(priority){if(!["low","normal","high","urgent"].includes(priority))return res.status(400).json({error:"Choose a valid ticket priority."});payload.priority=priority;}
  if(category){if(!["general","technical","website","training","billing","project","account","other"].includes(category))return res.status(400).json({error:"Choose a valid ticket category."});payload.category=category;}
  if(req.body?.assigned_to!==undefined){
    if(assignedTo){const staff=await authDatabasePool.query("SELECT user_id FROM public.stc_staff_roles WHERE user_id=$1 AND is_active=TRUE",[assignedTo]);if(!staff.rowCount)return res.status(400).json({error:"Select an active STC staff member."});}
    payload.assigned_to=assignedTo;
  }
  if(!Object.keys(payload).length)return res.status(400).json({error:"No valid ticket updates supplied."});
  payload.updated_at=new Date().toISOString();
  const keys=Object.keys(payload),values=[...Object.values(payload),id];
  try{
    const result=await authDatabasePool.query("UPDATE public.stc_tickets SET "+keys.map((key,i)=>key+"=$"+(i+1)).join(",")+" WHERE id=$"+values.length+" RETURNING *",values);
    if(!result.rowCount)return res.status(404).json({error:"Ticket not found."});
    await audit(req.user,"update_ticket","tickets",id,payload);
    return res.json({item:result.rows[0],message:"Ticket updated."});
  }catch(error){return sendError(res,error,400);}
});

app.get("/api/admin/:resource", requireStaff, async (req, res) => {
  const table = adminTables[req.params.resource];
  if (!table) return res.status(404).json({ error: "Unknown admin resource." });
  if (!(await staffCan(req, req.params.resource, "read"))) return res.status(403).json({ error: "Your staff role cannot access this section." });
  if (["projects","quotes","invoices"].includes(req.params.resource)) {
    try {
      const tableName = req.params.resource === "projects" ? "stc_projects" : req.params.resource === "quotes" ? "stc_quotes" : "stc_invoices";
      const result = await authDatabasePool.query(`
        SELECT r.*,
          COALESCE(NULLIF(profile.full_name,''), NULLIF(u.name,''), u.email, 'Unlinked client') AS client_name,
          u.email AS client_email,
          ${req.params.resource === "quotes" ? "enquiry.subject AS enquiry_subject, enquiry.service AS enquiry_service, NULL::numeric AS total_paid, r.amount AS balance_due" : req.params.resource === "invoices" ? "NULL::text AS enquiry_subject, NULL::text AS enquiry_service, COALESCE(payments.total_paid,0)::numeric AS total_paid, GREATEST(COALESCE(r.amount,0)-COALESCE(payments.total_paid,0),0)::numeric AS balance_due" : "NULL::text AS enquiry_subject, NULL::text AS enquiry_service, NULL::numeric AS total_paid, NULL::numeric AS balance_due"}
        FROM public.${tableName} r
        LEFT JOIN public.stc_profiles profile ON profile.user_id = r.client_user_id
        LEFT JOIN auth."user" u ON u.id = r.client_user_id
        ${req.params.resource === "quotes" ? "LEFT JOIN public.stc_enquiries enquiry ON enquiry.id = r.enquiry_id" : ""}
        ${req.params.resource === "invoices" ? "LEFT JOIN (SELECT invoice_id,SUM(amount) AS total_paid FROM public.stc_payments WHERE lower(status)='success' GROUP BY invoice_id) payments ON payments.invoice_id=r.id" : ""}
        ORDER BY r.created_at DESC NULLS LAST
        LIMIT 100
      `);
      return res.json({items:result.rows});
    } catch(error) { return sendError(res,error,500); }
  }
  if (req.params.resource === "media") {
    const { data, error } = await db.from("stc_media").select("*").order("created_at",{ascending:false}).limit(100);
    if (error) return sendError(res,error,500);
    const items=(data||[]).map(item=>({...item,url:item.storage_key?db.storage.from("stc-media").getPublicUrl(item.storage_key).data.publicUrl:null}));
    return res.json({items});
  }
  const { data, error } = await db.from(table).select("*").limit(100);
  if (error) return sendError(res, error, 500);
  res.json({ items: data || [] });
});
app.post("/api/admin/students", requireStaff, async (req,res)=>{
  if(!(await staffCan(req,"students","create")))return res.status(403).json({error:"Your staff role cannot add students."});
  const userId=clean(req.body?.user_id),fullName=clean(req.body?.full_name),institution=clean(req.body?.institution),department=clean(req.body?.department),studyLevel=clean(req.body?.study_level),phone=clean(req.body?.phone);
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId))return res.status(400).json({error:"Select a valid existing STC account."});
  if(!fullName||!institution||!department||!studyLevel)return res.status(400).json({error:"Full name, institution, department and study level are required."});
  if(fullName.length>120||phone.length>40||institution.length>180||department.length>160||studyLevel.length>80)return res.status(400).json({error:"One or more student fields exceed the allowed length."});
  try{
    const account=await authDatabasePool.query('SELECT id FROM auth."user" WHERE id=$1',[userId]);
    if(!account.rowCount)return res.status(404).json({error:"The selected STC account was not found."});
    const studentNumber=clean(req.body?.student_number)||("STC-STU-"+crypto.randomUUID().slice(0,8).toUpperCase());
    if(studentNumber.length>40)return res.status(400).json({error:"Student number must be 40 characters or fewer."});
    const duplicateNumber=await authDatabasePool.query("SELECT user_id FROM public.stc_profiles WHERE student_number=$1 AND user_id<>$2 LIMIT 1",[studentNumber,userId]);
    if(duplicateNumber.rowCount)return res.status(409).json({error:"That student number is already assigned to another account."});
    const result=await authDatabasePool.query(`
      INSERT INTO public.stc_profiles (user_id,full_name,phone,account_type,institution,department,study_level,student_number)
      VALUES ($1,$2,$3,'student',$4,$5,$6,$7)
      ON CONFLICT (user_id) DO UPDATE SET full_name=EXCLUDED.full_name,phone=EXCLUDED.phone,account_type='student',institution=EXCLUDED.institution,department=EXCLUDED.department,study_level=EXCLUDED.study_level,student_number=EXCLUDED.student_number,updated_at=NOW()
      WHERE public.stc_profiles.account_type IS NULL RETURNING *
    `,[userId,fullName,phone||null,institution,department,studyLevel,studentNumber]);
    if(!result.rowCount)return res.status(409).json({error:"This account already has a profile. Use User Profiles to review it first."});
    await audit(req.user,"create","students",userId,{student_number:studentNumber});
    res.status(201).json({item:result.rows[0]});
  }catch(error){return sendError(res,error,400);}
});
app.post("/api/admin/people", requireStaff, async (req,res) => {
  const resource=clean(req.body?.resource), mode=clean(req.body?.mode);
  if(!["profiles","students","clients"].includes(resource))return res.status(400).json({error:"Choose a valid people module."});
  if(!(await staffCan(req,resource,"create")))return res.status(403).json({error:"Your staff role cannot create records in this module."});
  const recordType=resource==="profiles"?"profile":resource==="students"?"student":"client";
  const fullName=clean(req.body?.full_name),email=clean(req.body?.email).toLowerCase(),phone=clean(req.body?.phone);
  const company=clean(req.body?.company),institution=clean(req.body?.institution),department=clean(req.body?.department),studyLevel=clean(req.body?.study_level);
  let studentNumber=clean(req.body?.student_number);
  if(!fullName||fullName.length>120||phone.length>40||email.length>254||company.length>160||institution.length>180||department.length>160||studyLevel.length>80||studentNumber.length>40)return res.status(400).json({error:"Check the required fields and maximum lengths."});
  if(recordType==="student"&&(!institution||!department||!studyLevel))return res.status(400).json({error:"Institution, department and study level are required for student records."});
  if(recordType==="student"&&!studentNumber)studentNumber="STC-STU-"+crypto.randomUUID().slice(0,8).toUpperCase();
  try {
    if(mode==="record_only"){
      const result=await authDatabasePool.query("INSERT INTO public.stc_directory_records(record_type,account_type,full_name,email,phone,company,institution,department,study_level,student_number,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *",[recordType,recordType==="profile"?(clean(req.body?.account_type)||null):recordType,fullName,email||null,phone||null,company||null,institution||null,department||null,studyLevel||null,studentNumber||null,req.user.id]);
      await audit(req.user,"create_record_only",resource,result.rows[0].id,{email:email||null});
      return res.status(201).json({item:{...result.rows[0],user_id:null,login_status:"No login account"}});
    }
    let userId=clean(req.body?.user_id);
    if(mode==="create_account"){
      const password=String(req.body?.password||"");
      if(!validEmail(email)||password.length<10||password.length>128)return res.status(400).json({error:"Enter a valid email and a password between 10 and 128 characters."});
      const existing=await authDatabasePool.query('SELECT id FROM auth."user" WHERE lower(email)=lower($1) LIMIT 1',[email]);
      if(existing.rowCount)return res.status(409).json({error:"An STC login already exists with this email. Choose Link Existing Account."});
      const created=await auth.api.signUpEmail({body:{name:fullName,email,password}});
      userId=clean(created?.user?.id||created?.id);
      if(!userId)return res.status(500).json({error:"The account was created but its ID could not be confirmed. Contact the administrator before retrying."});
    } else if(mode!=="link_existing") return res.status(400).json({error:"Choose a valid account creation method."});
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId))return res.status(400).json({error:"Select a valid existing STC login account."});
    const account=await authDatabasePool.query('SELECT id,email FROM auth."user" WHERE id=$1 LIMIT 1',[userId]);
    if(!account.rowCount)return res.status(404).json({error:"The selected STC login account was not found."});
    const existingProfile=await authDatabasePool.query("SELECT user_id FROM public.stc_profiles WHERE user_id=$1 LIMIT 1",[userId]);
    if(existingProfile.rowCount)return res.status(409).json({error:"This login already has a profile record. Review it in User Profiles first."});
    const values={full_name:fullName,phone:phone||null,account_type:recordType==="profile"?(clean(req.body?.account_type)||null):recordType};
    if(recordType==="client")values.company=company||null;
    if(recordType==="student")Object.assign(values,{institution,department,study_level:studyLevel,student_number:studentNumber});
    const keys=["user_id",...Object.keys(values)],params=[userId,...Object.values(values)],slots=params.map((_,i)=>"$"+(i+1));
    const inserted=await authDatabasePool.query("INSERT INTO public.stc_profiles("+keys.map(k=>'"'+k+'"').join(",")+") VALUES("+slots.join(",")+") RETURNING *",params);
    await audit(req.user,mode==="create_account"?"create_account_and_record":"link_existing_account",resource,userId,{email:account.rows[0].email});
    return res.status(201).json({item:{...inserted.rows[0],email:account.rows[0].email,login_status:"Login account linked"}});
  } catch(error) { return sendError(res,error,400); }
});

app.post("/api/admin/people/:id/link", requireStaff, async (req,res)=>{
  const resource=clean(req.body?.resource),recordId=clean(req.params.id),userId=clean(req.body?.user_id);
  if(!["profiles","students","clients"].includes(resource))return res.status(400).json({error:"Choose a valid people module."});
  if(!(await staffCan(req,resource,"update")))return res.status(403).json({error:"Your staff role cannot link accounts in this module."});
  const recordType=resource==="profiles"?"profile":resource==="students"?"student":"client";
  if(!/^[0-9a-f-]{36}$/i.test(recordId)||!/^[0-9a-f-]{36}$/i.test(userId))return res.status(400).json({error:"Select a valid record and STC login account."});
  const client=await authDatabasePool.connect();
  try{
    await client.query("BEGIN");
    const record=await client.query("SELECT * FROM public.stc_directory_records WHERE id=$1 AND record_type=$2 AND user_id IS NULL FOR UPDATE",[recordId,recordType]);
    if(!record.rowCount){await client.query("ROLLBACK");return res.status(404).json({error:"Standalone record not found."});}
    const account=await client.query('SELECT id,email FROM auth."user" WHERE id=$1',[userId]);
    if(!account.rowCount){await client.query("ROLLBACK");return res.status(404).json({error:"STC login account not found."});}
    const existing=await client.query("SELECT user_id FROM public.stc_profiles WHERE user_id=$1",[userId]);
    if(existing.rowCount){await client.query("ROLLBACK");return res.status(409).json({error:"This login already has a profile record."});}
    const row=record.rows[0],fields={full_name:row.full_name,phone:row.phone,account_type:row.account_type||recordType};
    if(recordType==="client")fields.company=row.company;
    if(recordType==="student")Object.assign(fields,{institution:row.institution,department:row.department,study_level:row.study_level,student_number:row.student_number});
    const keys=["user_id",...Object.keys(fields)],values=[userId,...Object.values(fields)],slots=values.map((_,i)=>"$"+(i+1));
    const inserted=await client.query("INSERT INTO public.stc_profiles("+keys.map(k=>'"'+k+'"').join(",")+") VALUES("+slots.join(",")+") RETURNING *",values);
    await client.query("DELETE FROM public.stc_directory_records WHERE id=$1",[recordId]);
    await client.query("COMMIT");
    await audit(req.user,"link_existing_account",resource,userId,{directory_record_id:recordId,email:account.rows[0].email});
    return res.json({item:inserted.rows[0],message:"Existing login linked to the record."});
  }catch(error){await client.query("ROLLBACK").catch(()=>{});return sendError(res,error,400);}finally{client.release();}
});

app.post("/api/admin/enrollments", requireStaff, async (req,res)=>{
 if(!(await staffCan(req,"enrollments","create")))return res.status(403).json({error:"Your staff role cannot create training enrolments."});
 const userId=clean(req.body?.user_id),course=clean(req.body?.course_name),mode=clean(req.body?.mode)||"onsite",status=clean(req.body?.status)||"pending";
 const institution=clean(req.body?.institution),department=clean(req.body?.department),level=clean(req.body?.study_level),duration=clean(req.body?.placement_duration),supervisor=clean(req.body?.supervisor),start=clean(req.body?.start_date);
 const statuses=["pending","approved","in_progress","completed","rejected","withdrawn"];
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId))return res.status(400).json({error:"Choose a valid STC student account."});
 if(!course||course.length>160||mode.length>40||institution.length>180||department.length>160||level.length>80||duration.length>80||supervisor.length>160||!statuses.includes(status))return res.status(400).json({error:"Check the enrolment details."});
 if(start&&!/^\d{4}-\d{2}-\d{2}$/.test(start))return res.status(400).json({error:"Enter a valid start date."});
 try{const student=await authDatabasePool.query("SELECT institution,department,study_level FROM public.stc_profiles WHERE user_id=$1 AND account_type='student'",[userId]);if(!student.rowCount)return res.status(404).json({error:"The selected account does not have a student profile."});const p=student.rows[0];const q=await db.from("stc_training_enrollments").insert({user_id:userId,course_name:course,mode,institution:institution||p.institution||null,department:department||p.department||null,study_level:level||p.study_level||null,placement_duration:duration||null,start_date:start||null,supervisor:supervisor||null,status}).select("*").single();if(q.error)return sendError(res,q.error,400);await audit(req.user,"create","enrollments",q.data.id,{user_id:userId,course_name:course});await db.from("stc_notifications").insert({user_id:userId,title:"Training enrolment updated",body:"You have been added to "+course+". Current status: "+status.replaceAll("_"," ")+ "."});res.status(201).json({item:q.data,message:"Training enrolment created."});}catch(e){return sendError(res,e,400);}
});
app.post("/api/admin/quotes/:id/convert-to-invoice", requireStaff, async (req,res) => {
  if (!(await staffCan(req,"invoices","create"))) return res.status(403).json({error:"Your role cannot create invoices."});
  const quoteId=Number(req.params.id);
  if(!Number.isInteger(quoteId)||quoteId<1)return res.status(400).json({error:"Invalid quote ID."});
  try {
    const quote=await authDatabasePool.query("SELECT * FROM public.stc_quotes WHERE id=$1 LIMIT 1",[quoteId]);
    if(!quote.rowCount)return res.status(404).json({error:"Quote not found."});
    const source=quote.rows[0];
    const existing=await authDatabasePool.query("SELECT id,reference FROM public.stc_invoices WHERE quote_id=$1 ORDER BY created_at DESC LIMIT 1",[quoteId]);
    if(existing.rowCount)return res.status(409).json({error:"An invoice already exists for this quote.",invoice:existing.rows[0]});
    const reference="STC-INV-"+new Date().getFullYear()+"-"+crypto.randomUUID().slice(0,8).toUpperCase();
    const inserted=await authDatabasePool.query("INSERT INTO public.stc_invoices(client_user_id,project_id,quote_id,reference,description,amount,currency,status,due_date) VALUES($1,$2,$3,$4,$5,$6,$7,'pending',$8) RETURNING *",
      [source.client_user_id,source.project_id||null,source.id,reference,[source.title,source.description,source.scope_of_work].filter(Boolean).join("\\n\\n"),Number(source.amount),source.currency||"NGN",req.body?.due_date||null]);
    await audit(req.user,"convert_quote_to_invoice","invoices",inserted.rows[0].id,{quote_id:quoteId,quote_reference:source.reference});
    return res.status(201).json({item:inserted.rows[0],message:"Invoice created from quote."});
  } catch(error){return sendError(res,error,400);}
});
app.post("/api/admin/:resource", requireStaff, async (req, res) => {
  const resource = req.params.resource;
  const table = adminTables[resource];
  if (!table || ["payments", "media", "certificates", "awards"].includes(resource)) {
    return res.status(403).json({ error: "This resource cannot be created here." });
  }
  if (resource === "profiles") {
    if (!(await staffCan(req,"profiles","create"))) return res.status(403).json({error:"Your staff role cannot create user profiles."});
    const user_id=clean(req.body?.user_id);
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(user_id)) return res.status(400).json({error:"Select a valid existing STC account."});
    const account=await authDatabasePool.query('SELECT id FROM auth."user" WHERE id=$1 LIMIT 1',[user_id]);
    if(!account.rowCount)return res.status(404).json({error:"The selected STC account does not exist."});
    const allowed=["full_name","phone","company","account_type","institution","department","study_level","student_number"];
    const payload=Object.fromEntries(allowed.filter(key=>req.body?.[key]!==undefined).map(key=>[key,req.body[key]===null?null:String(req.body[key]).trim()]));
    if(payload.account_type!==undefined&&!["student","client"].includes(payload.account_type))return res.status(400).json({error:"Choose Student or Client as the account type."});
    if(!payload.full_name)return res.status(400).json({error:"Full name is required."});
    try {
      const keys=["user_id",...Object.keys(payload)], values=[user_id,...Object.values(payload)];
      const slots=values.map((_,i)=>"$"+(i+1));
      const result=await authDatabasePool.query("INSERT INTO public.stc_profiles ("+keys.map(k=>'"'+k+'"').join(",")+") VALUES ("+slots.join(",")+") ON CONFLICT (user_id) DO NOTHING RETURNING *",values);
      if(!result.rowCount)return res.status(409).json({error:"This account already has a profile. Edit the existing profile instead."});
      await audit(req.user,"create","profiles",user_id,{fields:Object.keys(payload)});
      return res.status(201).json({item:result.rows[0]});
    } catch(error){return sendError(res,error,400);}
  }
  if (resource === "staff") {
    if (req.staffRole !== "super_admin") return res.status(403).json({ error: "Only the CEO administrator can manage staff roles." });
    const user_id = clean(req.body?.user_id);
    const role = clean(req.body?.role);
    const roleCheck=await db.from("stc_staff_role_definitions").select("role_key").eq("role_key",role).maybeSingle();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(user_id) || !roleCheck.data) return res.status(400).json({ error: "Select an existing STC account and choose a valid staff role." });
    if (user_id === req.user.id) return res.status(409).json({ error: "Your own administrator account cannot be assigned through this form." });
    const accountCheck = await authDatabasePool.query('SELECT id FROM auth."user" WHERE id = $1 LIMIT 1', [user_id]);
    if (!accountCheck.rowCount) return res.status(404).json({ error: "That STC account could not be found. Search and select an account from the results." });
    const { data, error } = await db.from("stc_staff_roles").upsert({ user_id, role, is_active: true }, { onConflict: "user_id" }).select("*").single();
    if (error) return sendError(res, error, 400);
    await audit(req.user, "assign_staff_role", "staff", user_id, { role });
    return res.status(201).json({ item: data });
  }
  if (!(await staffCan(req, resource, "create"))) return res.status(403).json({ error: "Your staff role cannot create records in this section." });
  const fields = {
    enquiries: ["name", "email", "phone", "service", "subject", "message"],
    projects: ["client_user_id", "title", "description", "service", "status", "progress", "start_date", "due_date", "priority", "budget_amount", "currency", "project_manager", "assigned_team", "deliverables", "internal_notes"],
    quotes: ["client_user_id", "enquiry_id", "reference", "title", "description", "scope_of_work", "amount", "subtotal", "discount_amount", "tax_rate", "tax_amount", "currency", "payment_terms", "terms_conditions", "status", "valid_until"],
    invoices: ["client_user_id", "project_id", "quote_id", "reference", "description", "amount", "currency", "status", "due_date"],
    tickets: ["client_user_id", "subject", "message", "status", "priority"],
    services: ["slug", "name", "summary", "description", "active", "sort_order"],
    posts: ["title", "slug", "excerpt", "body", "status", "published_at"],
    portfolio: ["title", "slug", "category", "summary", "details", "url", "featured"]
  }[resource];
  const payload = Object.fromEntries(fields.filter(key => req.body?.[key] !== undefined).map(key => [key, req.body[key]]));
  if (resource === "portfolio") {
    payload.title = clean(payload.title);
    payload.slug = clean(payload.slug || payload.title).toLowerCase().replace(/&/g,"and").replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"");
    payload.category = clean(payload.category);
    payload.summary = clean(payload.summary);
    payload.details = String(payload.details ?? "").trim();
    payload.url = clean(payload.url);
    payload.featured = payload.featured === true || payload.featured === "true";
    if (!payload.title || payload.title.length > 180 || !payload.slug || payload.slug.length > 180 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(payload.slug)) return res.status(400).json({error:"Enter a project title and valid URL slug."});
    if (payload.category.length > 100 || payload.summary.length > 500 || payload.details.length > 12000) return res.status(400).json({error:"Check the portfolio category, summary and project details lengths."});
    if (payload.url && !/^https?:\/\//i.test(payload.url)) return res.status(400).json({error:"Project link must begin with http:// or https://."});
    const duplicate = await db.from("stc_portfolio").select("id").eq("slug",payload.slug).maybeSingle();
    if (duplicate.data) return res.status(409).json({error:"That portfolio URL slug is already in use."});
  }
  if (resource === "posts") {
    payload.title = clean(payload.title);
    payload.slug = clean(payload.slug || payload.title).toLowerCase().replace(/&/g,"and").replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"");
    payload.excerpt = clean(payload.excerpt);
    payload.body = String(payload.body ?? "").trim();
    payload.status = clean(payload.status) || "draft";
    if (!payload.title || payload.title.length > 180 || !payload.body || payload.body.length > 30000 || payload.slug.length > 180 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(payload.slug)) return res.status(400).json({error:"Enter a title, valid URL slug and article body. Title and slug must be 180 characters or fewer."});
    if (payload.excerpt.length > 500) return res.status(400).json({error:"The post excerpt must be 500 characters or fewer."});
    if (!["draft","published","archived"].includes(payload.status)) return res.status(400).json({error:"Choose Draft, Published or Archived."});
    if (payload.published_at && !Number.isFinite(Date.parse(payload.published_at))) return res.status(400).json({error:"Enter a valid publication date."});
    const duplicate = await db.from("stc_posts").select("id").eq("slug",payload.slug).maybeSingle();
    if (duplicate.data) return res.status(409).json({error:"That post URL slug is already in use."});
    if (payload.status === "published" && !payload.published_at) payload.published_at = new Date().toISOString();
    if (payload.status !== "published" && !payload.published_at) payload.published_at = null;
  }
  if (resource === "services") {
    payload.slug = clean(payload.slug).toLowerCase().replace(/[^a-z0-9-]+/g,"-").replace(/^-+|-+$/g,"");
    payload.name = clean(payload.name);
    payload.summary = clean(payload.summary);
    payload.description = clean(payload.description);
    payload.active = payload.active === undefined ? true : payload.active === true || payload.active === "true";
    payload.sort_order = payload.sort_order === undefined || payload.sort_order === "" ? 0 : Number(payload.sort_order);
    if (!payload.name || payload.name.length > 120 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(payload.slug) || payload.slug.length > 140) return res.status(400).json({error:"Enter a service name and a valid URL slug (letters, numbers and hyphens)."});
    if (payload.summary.length > 300 || payload.description.length > 12000 || !Number.isInteger(payload.sort_order) || payload.sort_order < 0 || payload.sort_order > 10000) return res.status(400).json({error:"Check the service summary, description and display order."});
    const duplicate = await db.from("stc_services").select("id").eq("slug",payload.slug).maybeSingle();
    if (duplicate.data) return res.status(409).json({error:"That service URL slug is already in use."});
  }
  if (resource === "invoices") {
    payload.reference = clean(payload.reference) || ("STC-INV-" + new Date().getFullYear() + "-" + crypto.randomUUID().slice(0,8).toUpperCase());
    payload.currency = clean(payload.currency) || "NGN";
    payload.status = clean(payload.status) || "pending";
    payload.amount = Number(payload.amount);
    if (!Number.isFinite(payload.amount) || payload.amount <= 0) return res.status(400).json({error:"Invoice amount must be greater than zero."});
    if (!["draft","pending","partially_paid","overdue","cancelled"].includes(payload.status)) return res.status(400).json({error:"Choose a valid invoice status."});
    if (payload.due_date && !/^\\d{4}-\\d{2}-\\d{2}$/.test(String(payload.due_date))) return res.status(400).json({error:"Enter a valid invoice due date."});
  }
  if (resource === "quotes") {
    payload.reference = clean(payload.reference) || ("STC-QT-" + new Date().getFullYear() + "-" + crypto.randomUUID().slice(0,8).toUpperCase());
    payload.currency = clean(payload.currency) || "NGN";
    payload.status = clean(payload.status) || "draft";
    payload.amount = Number(payload.amount);
    payload.subtotal = payload.subtotal === undefined || payload.subtotal === "" ? payload.amount : Number(payload.subtotal);
    payload.discount_amount = payload.discount_amount === undefined || payload.discount_amount === "" ? 0 : Number(payload.discount_amount);
    payload.tax_rate = payload.tax_rate === undefined || payload.tax_rate === "" ? 0 : Number(payload.tax_rate);
    payload.tax_amount = payload.tax_amount === undefined || payload.tax_amount === "" ? 0 : Number(payload.tax_amount);
    if (!Number.isFinite(payload.amount) || payload.amount < 0 || !Number.isFinite(payload.subtotal) || payload.subtotal < 0 || !Number.isFinite(payload.discount_amount) || payload.discount_amount < 0 || !Number.isFinite(payload.tax_rate) || payload.tax_rate < 0 || payload.tax_rate > 100 || !Number.isFinite(payload.tax_amount) || payload.tax_amount < 0) return res.status(400).json({error:"Enter valid non-negative quote amounts and a tax rate from 0 to 100."});
    if (!["draft","sent","accepted","rejected","expired"].includes(payload.status)) return res.status(400).json({error:"Choose a valid quote status."});
    if (payload.status === "sent") payload.sent_at = new Date().toISOString();
    if (payload.status === "accepted") payload.accepted_at = new Date().toISOString();
    if (payload.status === "rejected") payload.rejected_at = new Date().toISOString();
  }
  if (resource === "projects") {
    payload.project_reference = "STC-PRJ-" + new Date().getFullYear() + "-" + crypto.randomUUID().slice(0,8).toUpperCase();
    payload.priority = clean(payload.priority) || "normal";
    payload.currency = clean(payload.currency) || "NGN";
    payload.progress = payload.progress === undefined ? 0 : Number(payload.progress);
    if (!Number.isFinite(payload.progress) || payload.progress < 0 || payload.progress > 100) return res.status(400).json({error:"Project progress must be between 0 and 100."});
    if (!["low","normal","high","urgent"].includes(payload.priority)) return res.status(400).json({error:"Choose a valid project priority."});
    if (!["draft","pending","in_progress","on_hold","review","completed","cancelled"].includes(payload.status)) return res.status(400).json({error:"Choose a valid project status."});
    if (payload.budget_amount !== undefined && payload.budget_amount !== null && payload.budget_amount !== "" && (!Number.isFinite(Number(payload.budget_amount)) || Number(payload.budget_amount) < 0)) return res.status(400).json({error:"Project budget must be a non-negative amount."});
    if (payload.budget_amount === "") payload.budget_amount = null;
  }
  if (["projects", "quotes", "invoices", "tickets"].includes(resource) && !payload.client_user_id) {
    return res.status(400).json({ error: "A client user ID is required." });
  }
  const { data, error } = await db.from(table).insert(payload).select("*").single();
  if (error) return sendError(res, error, 400);
  await audit(req.user, "create", resource, data.id, { fields: Object.keys(payload) });
  res.status(201).json({ item: data });
});
app.patch("/api/admin/students/:id", requireStaff, async (req,res)=>{
  if(!(await staffCan(req,"students","update")))return res.status(403).json({error:"Your staff role cannot edit students."});
  const userId=clean(req.params.id);
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId))return res.status(400).json({error:"Invalid student account ID."});
  const directoryCheck=await authDatabasePool.query("SELECT id FROM public.stc_directory_records WHERE id=$1 AND record_type='student' AND user_id IS NULL",[userId]);
  if(directoryCheck.rowCount){
    const allowedDirectory=["full_name","email","phone","institution","department","study_level","student_number"];
    const payloadDirectory=Object.fromEntries(allowedDirectory.filter(k=>req.body?.[k]!==undefined).map(k=>[k,clean(req.body[k])]));
    if(!Object.keys(payloadDirectory).length)return res.status(400).json({error:"No student fields supplied."});
    if(payloadDirectory.full_name!==undefined&&!payloadDirectory.full_name)return res.status(400).json({error:"Student name cannot be empty."});
    const keys=Object.keys(payloadDirectory),values=[...Object.values(payloadDirectory),userId],sets=keys.map((key,i)=>key+"=$"+(i+1));
    const updated=await authDatabasePool.query("UPDATE public.stc_directory_records SET "+sets.join(",")+",updated_at=NOW() WHERE id=$"+values.length+" RETURNING *",values);
    await audit(req.user,"update","students",userId,{record_only:true,fields:keys});
    return res.json({item:updated.rows[0]});
  }
  const allowed=["full_name","phone","institution","department","study_level","student_number"];
  const payload=Object.fromEntries(allowed.filter(k=>req.body?.[k]!==undefined).map(k=>[k,clean(req.body[k])]));
  if(!Object.keys(payload).length)return res.status(400).json({error:"No student fields supplied."});
  if(payload.full_name!==undefined&&!payload.full_name)return res.status(400).json({error:"Student name cannot be empty."});
  if(payload.student_number!==undefined&&payload.student_number.length>40)return res.status(400).json({error:"Student number must be 40 characters or fewer."});
  if(payload.full_name?.length>120||payload.phone?.length>40||payload.institution?.length>180||payload.department?.length>160||payload.study_level?.length>80)return res.status(400).json({error:"One or more student fields exceed the allowed length."});
  if(["institution","department","study_level"].some(k=>payload[k]!==undefined&&!payload[k]))return res.status(400).json({error:"Institution, department and study level cannot be empty."});
  const keys=Object.keys(payload),values=[...Object.values(payload),userId];
  try{
    if(payload.student_number){const duplicate=await authDatabasePool.query("SELECT user_id FROM public.stc_profiles WHERE student_number=$1 AND user_id<>$2 LIMIT 1",[payload.student_number,userId]);if(duplicate.rowCount)return res.status(409).json({error:"That student number is already assigned to another student."});}
    const assignments=keys.map((key,index)=>key+"=$"+(index+1)).join(",");
    const result=await authDatabasePool.query("UPDATE public.stc_profiles SET "+assignments+",updated_at=NOW() WHERE user_id=$"+values.length+" AND account_type='student' RETURNING *",values);
    if(!result.rowCount)return res.status(404).json({error:"Student record not found."});
    await audit(req.user,"update","students",userId,{fields:keys});
    res.json({item:result.rows[0]});
  }catch(error){return sendError(res,error,400);}
});
app.patch("/api/admin/:resource/:id", requireStaff, async (req, res) => {
  const resource = req.params.resource;
  const table = adminTables[resource];
  if (resource === "profiles") {
    if (!(await staffCan(req,"profiles","update"))) return res.status(403).json({error:"Your staff role cannot edit user profiles."});
    const userId=clean(req.params.id);
    const directoryCheck=await authDatabasePool.query("SELECT id FROM public.stc_directory_records WHERE id=$1 AND record_type='profile' AND user_id IS NULL",[userId]);
    if(directoryCheck.rowCount){
      const allowedDirectory=["full_name","email","phone","company","account_type","institution","department","study_level","student_number"];
      const payloadDirectory=Object.fromEntries(allowedDirectory.filter(key=>req.body?.[key]!==undefined).map(key=>[key,req.body[key]===null?null:String(req.body[key]).trim()]));
      if(!Object.keys(payloadDirectory).length)return res.status(400).json({error:"No profile fields were supplied."});
      if(payloadDirectory.full_name!==undefined&&!payloadDirectory.full_name)return res.status(400).json({error:"Full name cannot be empty."});
      const keys=Object.keys(payloadDirectory),values=[...Object.values(payloadDirectory),userId],sets=keys.map((key,i)=>key+"=$"+(i+1));
      const result=await authDatabasePool.query("UPDATE public.stc_directory_records SET "+sets.join(",")+",updated_at=NOW() WHERE id=$"+values.length+" RETURNING *",values);
      await audit(req.user,"update","profiles",userId,{record_only:true,fields:keys});
      return res.json({item:result.rows[0]});
    }
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId))return res.status(400).json({error:"Invalid profile account ID."});
    const allowed=["full_name","phone","company","account_type","institution","department","study_level","student_number"];
    const payload=Object.fromEntries(allowed.filter(key=>req.body?.[key]!==undefined).map(key=>[key,req.body[key]===null?null:String(req.body[key]).trim()]));
    if(payload.account_type!==undefined&&!["student","client"].includes(payload.account_type))return res.status(400).json({error:"Choose Student or Client as the account type."});
    if(payload.full_name!==undefined&&!payload.full_name)return res.status(400).json({error:"Full name cannot be empty."});
    if(!Object.keys(payload).length)return res.status(400).json({error:"No profile fields were supplied."});
    const sets=Object.keys(payload).map((key,i)=>'"'+key+'"=$'+(i+1)), values=[...Object.values(payload),userId];
    try {
      const result=await authDatabasePool.query("UPDATE public.stc_profiles SET "+sets.join(",")+", updated_at=NOW() WHERE user_id=$"+values.length+" RETURNING *",values);
      if(!result.rowCount)return res.status(404).json({error:"Profile not found. Create a profile for this account first."});
      await audit(req.user,"update","profiles",userId,{fields:Object.keys(payload)});
      return res.json({item:result.rows[0]});
    }catch(error){return sendError(res,error,400);}
  }
  if (!table || resource === "profiles") return res.status(403).json({ error: "This resource cannot be edited here." });
  if (resource === "staff") {
    if (req.staffRole !== "super_admin") return res.status(403).json({ error: "Only the CEO administrator can manage staff roles." });
    if (req.params.id === req.user.id) return res.status(409).json({ error: "You cannot change or suspend your own administrator access." });
    const payload = {};
    if (typeof req.body?.role === "string") { const roleCheck=await db.from("stc_staff_role_definitions").select("role_key").eq("role_key",req.body.role).maybeSingle(); if(roleCheck.data) payload.role=req.body.role; }
    if (typeof req.body?.is_active === "boolean") payload.is_active = req.body.is_active;
    if (!Object.keys(payload).length) return res.status(400).json({ error: "No valid staff fields supplied." });
    const { data, error } = await db.from("stc_staff_roles").update(payload).eq("user_id", req.params.id).select("*").maybeSingle();
    if (error) return sendError(res, error, 400);
    if (!data) return res.status(404).json({ error: "Staff record not found." });
    await audit(req.user, "update_staff_role", "staff", req.params.id, payload);
    return res.json({ item: data });
  }
  if (!(await staffCan(req, resource, "update"))) return res.status(403).json({ error: "Your staff role cannot edit this section." });
  const editable = {
    certificates: ["certificate_title","programme","grade","description","status"], awards: ["status","award_title","award_type","description","award_level","award_scope","award_period","achievement_date","recipient_role","award_year","award_criteria"], enquiries: ["name","email","phone","service","subject","message","status"], enrollments: ["course_name","mode","institution","department","study_level","placement_duration","start_date","supervisor","status"], projects: ["title", "description", "service", "status", "progress", "start_date", "due_date", "priority", "budget_amount", "currency", "project_manager", "assigned_team", "deliverables", "internal_notes"],
    quotes: ["title", "description", "scope_of_work", "amount", "subtotal", "discount_amount", "tax_rate", "tax_amount", "currency", "payment_terms", "terms_conditions", "status", "valid_until"],
    invoices: ["description", "amount", "currency", "status", "due_date"],
    tickets: ["status", "priority"],
    services: ["slug", "name", "summary", "description", "active", "sort_order"],
    posts: ["title", "slug", "excerpt", "body", "status", "published_at"],
    portfolio: ["title", "slug", "category", "summary", "details", "url", "featured"],
    media: ["title", "description", "category", "is_featured", "is_published"]
  }[resource];
  if (!editable) return res.status(404).json({ error: "Unknown admin resource." });
  const payload = Object.fromEntries(editable.filter(key => req.body?.[key] !== undefined).map(key => [key, req.body[key]]));
  if (resource === "media") {
    if (payload.title !== undefined) { payload.title = clean(payload.title); if (!payload.title || payload.title.length > 160) return res.status(400).json({error:"Media title is required and must be 160 characters or fewer."}); }
    if (payload.description !== undefined) { payload.description = clean(payload.description); if (payload.description.length > 1200) return res.status(400).json({error:"Media description must be 1,200 characters or fewer."}); }
    if (payload.category !== undefined) { payload.category = clean(payload.category); if (!payload.category || payload.category.length > 100) return res.status(400).json({error:"Media category is required and must be 100 characters or fewer."}); }
    if (payload.is_featured !== undefined) payload.is_featured = payload.is_featured === true || payload.is_featured === "true";
    if (payload.is_published !== undefined) payload.is_published = payload.is_published === true || payload.is_published === "true";
  }
  if (resource === "portfolio") {
    if (payload.title !== undefined) { payload.title = clean(payload.title); if (!payload.title || payload.title.length > 180) return res.status(400).json({error:"Project title is required and must be 180 characters or fewer."}); }
    if (payload.slug !== undefined || payload.title !== undefined) {
      const nextSlug = clean(payload.slug !== undefined ? payload.slug : payload.title).toLowerCase().replace(/&/g,"and").replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"");
      if (!nextSlug || nextSlug.length > 180 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(nextSlug)) return res.status(400).json({error:"Enter a valid portfolio URL slug."});
      const duplicate = await db.from("stc_portfolio").select("id").eq("slug",nextSlug).neq("id",Number(req.params.id)).maybeSingle();
      if (duplicate.data) return res.status(409).json({error:"That portfolio URL slug is already in use."});
      payload.slug = nextSlug;
    }
    if (payload.category !== undefined) { payload.category = clean(payload.category); if (payload.category.length > 100) return res.status(400).json({error:"Portfolio category must be 100 characters or fewer."}); }
    if (payload.summary !== undefined) { payload.summary = clean(payload.summary); if (payload.summary.length > 500) return res.status(400).json({error:"Portfolio summary must be 500 characters or fewer."}); }
    if (payload.details !== undefined) { payload.details = String(payload.details ?? "").trim(); if (payload.details.length > 12000) return res.status(400).json({error:"Portfolio details must be 12,000 characters or fewer."}); }
    if (payload.url !== undefined) { payload.url = clean(payload.url); if (payload.url && !/^https?:\/\//i.test(payload.url)) return res.status(400).json({error:"Project link must begin with http:// or https://."}); }
    if (payload.featured !== undefined) payload.featured = payload.featured === true || payload.featured === "true";
  }
  if (resource === "posts") {
    if (payload.title !== undefined) { payload.title = clean(payload.title); if (!payload.title || payload.title.length > 180) return res.status(400).json({error:"Post title is required and must be 180 characters or fewer."}); }
    if (payload.slug !== undefined || payload.title !== undefined) {
      const nextSlug = clean(payload.slug !== undefined ? payload.slug : payload.title).toLowerCase().replace(/&/g,"and").replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"");
      if (!nextSlug || nextSlug.length > 180 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(nextSlug)) return res.status(400).json({error:"Enter a valid post URL slug."});
      const duplicate = await db.from("stc_posts").select("id").eq("slug",nextSlug).neq("id",Number(req.params.id)).maybeSingle();
      if (duplicate.data) return res.status(409).json({error:"That post URL slug is already in use."});
      payload.slug = nextSlug;
    }
    if (payload.excerpt !== undefined) { payload.excerpt = clean(payload.excerpt); if (payload.excerpt.length > 500) return res.status(400).json({error:"The post excerpt must be 500 characters or fewer."}); }
    if (payload.body !== undefined) { payload.body = String(payload.body ?? "").trim(); if (!payload.body || payload.body.length > 30000) return res.status(400).json({error:"Post body is required and must be 30,000 characters or fewer."}); }
    if (payload.status !== undefined && !["draft","published","archived"].includes(payload.status)) return res.status(400).json({error:"Choose Draft, Published or Archived."});
    if (payload.published_at !== undefined && payload.published_at !== null && payload.published_at !== "" && !Number.isFinite(Date.parse(payload.published_at))) return res.status(400).json({error:"Enter a valid publication date."});
    if (payload.status === "published" && !payload.published_at) payload.published_at = new Date().toISOString();
  }
  if (resource === "services") {
    if (payload.slug !== undefined) {
      payload.slug = clean(payload.slug).toLowerCase().replace(/[^a-z0-9-]+/g,"-").replace(/^-+|-+$/g,"");
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(payload.slug) || payload.slug.length > 140) return res.status(400).json({error:"Enter a valid URL slug using letters, numbers and hyphens."});
      const duplicate = await db.from("stc_services").select("id").eq("slug",payload.slug).neq("id",Number(req.params.id)).maybeSingle();
      if (duplicate.data) return res.status(409).json({error:"That service URL slug is already in use."});
    }
    if (payload.name !== undefined) { payload.name = clean(payload.name); if (!payload.name || payload.name.length > 120) return res.status(400).json({error:"Enter a valid service name."}); }
    if (payload.summary !== undefined) { payload.summary = clean(payload.summary); if (payload.summary.length > 300) return res.status(400).json({error:"Service summary must be 300 characters or fewer."}); }
    if (payload.description !== undefined) { payload.description = clean(payload.description); if (payload.description.length > 12000) return res.status(400).json({error:"Service description is too long."}); }
    if (payload.active !== undefined) payload.active = payload.active === true || payload.active === "true";
    if (payload.sort_order !== undefined) { payload.sort_order = Number(payload.sort_order); if (!Number.isInteger(payload.sort_order) || payload.sort_order < 0 || payload.sort_order > 10000) return res.status(400).json({error:"Display order must be a whole number from 0 to 10000."}); }
  }
  if (resource === "invoices") {
    if (payload.amount !== undefined && (!Number.isFinite(Number(payload.amount)) || Number(payload.amount) <= 0)) return res.status(400).json({error:"Invoice amount must be greater than zero."});
    if (payload.amount !== undefined) payload.amount = Number(payload.amount);
    if (payload.status !== undefined && !["draft","pending","partially_paid","overdue","cancelled"].includes(payload.status)) return res.status(400).json({error:"Paid status is controlled by verified payments."});
    if (payload.due_date && !/^\\d{4}-\\d{2}-\\d{2}$/.test(String(payload.due_date))) return res.status(400).json({error:"Enter a valid invoice due date."});
  }
  if (resource === "quotes") {
    for (const key of ["amount","subtotal","discount_amount","tax_rate","tax_amount"]) if (payload[key] !== undefined && payload[key] !== null && payload[key] !== "" && (!Number.isFinite(Number(payload[key])) || Number(payload[key]) < 0)) return res.status(400).json({error:"Quote amounts and tax rate must be valid non-negative numbers."});
    if (payload.tax_rate !== undefined && Number(payload.tax_rate) > 100) return res.status(400).json({error:"Tax rate cannot exceed 100 percent."});
    for (const key of ["amount","subtotal","discount_amount","tax_rate","tax_amount"]) if (payload[key] !== undefined && payload[key] !== null && payload[key] !== "") payload[key] = Number(payload[key]);
    if (payload.status !== undefined && !["draft","sent","accepted","rejected","expired"].includes(payload.status)) return res.status(400).json({error:"Choose a valid quote status."});
    if (payload.status === "sent") payload.sent_at = new Date().toISOString();
    if (payload.status === "accepted") payload.accepted_at = new Date().toISOString();
    if (payload.status === "rejected") payload.rejected_at = new Date().toISOString();
  }
  if (resource === "projects") {
    if (payload.progress !== undefined && (!Number.isFinite(Number(payload.progress)) || Number(payload.progress) < 0 || Number(payload.progress) > 100)) return res.status(400).json({error:"Project progress must be between 0 and 100."});
    if (payload.priority !== undefined && !["low","normal","high","urgent"].includes(payload.priority)) return res.status(400).json({error:"Choose a valid project priority."});
    if (payload.status !== undefined && !["draft","pending","in_progress","on_hold","review","completed","cancelled"].includes(payload.status)) return res.status(400).json({error:"Choose a valid project status."});
    if (payload.budget_amount !== undefined && payload.budget_amount !== null && payload.budget_amount !== "" && (!Number.isFinite(Number(payload.budget_amount)) || Number(payload.budget_amount) < 0)) return res.status(400).json({error:"Project budget must be a non-negative amount."});
    if (payload.budget_amount === "") payload.budget_amount = null;
    payload.updated_at = new Date().toISOString();
  }
  if (resource==="enquiries" && payload.status!==undefined && !["new","in_review","contacted","qualified","converted","closed"].includes(payload.status)) return res.status(400).json({error:"Choose a valid enquiry status."});
  if (resource==="enquiries" && payload.email!==undefined && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(payload.email))) return res.status(400).json({error:"Enter a valid enquiry email address."});
  if (resource==="enrollments" && payload.status!==undefined && !["pending","approved","in_progress","completed","rejected","withdrawn"].includes(payload.status)) return res.status(400).json({error:"Choose a valid enrolment status."});
  if (["certificates","awards"].includes(resource) && payload.status!==undefined && !["draft","issued","revoked"].includes(payload.status)) return res.status(400).json({error:"Credential status must be draft, issued or revoked."});
  if(resource==="certificates"){
    if(payload.certificate_title!==undefined&&(!String(payload.certificate_title).trim()||String(payload.certificate_title).length>160))return res.status(400).json({error:"Certificate title is required and must be 160 characters or fewer."});
    if(payload.programme!==undefined&&(!String(payload.programme).trim()||String(payload.programme).length>180))return res.status(400).json({error:"Programme name is required and must be 180 characters or fewer."});
    if(payload.grade!==undefined&&String(payload.grade).length>80)return res.status(400).json({error:"Grade must be 80 characters or fewer."});
    if(payload.description!==undefined&&String(payload.description).length>2000)return res.status(400).json({error:"Description must be 2,000 characters or fewer."});
    if(payload.status==="issued"){
      const {data:sig,error:sigError}=await db.from("stc_brand_signatures").select("signer_name,signer_title,signature_key").eq("id",1).maybeSingle();
      if(sigError)return sendError(res,sigError,500);
      if(!sig?.signer_name||!sig?.signer_title||!sig?.signature_key)return res.status(409).json({error:"Save the official signatory name, title and PNG signature before issuing this certificate."});
      payload.signer_name=sig.signer_name;payload.signer_title=sig.signer_title;payload.signature_key=sig.signature_key;payload.issued_at=new Date().toISOString();
    }
  }
  if (resource === "invoices" && payload.status === "paid") {
    return res.status(400).json({ error: "Invoices are marked paid only after server-side payment verification." });
  }
  if (!Object.keys(payload).length) return res.status(400).json({ error: "No editable fields supplied." });
  const { data, error } = await db.from(table).update(payload).eq("id", Number(req.params.id)).select("*").maybeSingle();
  if (error) return sendError(res, error, 400);
  if (!data) return res.status(404).json({ error: "Record not found." });
  await audit(req.user, "update", resource, req.params.id, { fields: Object.keys(payload) });
  res.json({ item: data });
});
app.delete("/api/admin/:resource/:id", requireStaff, async (req,res,next) => {
  const resource=req.params.resource, table=adminTables[resource];
  if(resource==="profiles"){
    if(!(await staffCan(req,"profiles","delete")))return res.status(403).json({error:"Your staff role cannot delete user profiles."});
    const userId=clean(req.params.id);
    const standalone=await authDatabasePool.query("DELETE FROM public.stc_directory_records WHERE id=$1 AND record_type='profile' AND user_id IS NULL RETURNING id",[userId]);
    if(standalone.rowCount){await audit(req.user,"delete","profiles",userId,{record_only:true});return res.json({message:"Standalone profile record deleted."});}
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId))return res.status(400).json({error:"Invalid profile account ID."});
    try{
      const result=await authDatabasePool.query("DELETE FROM public.stc_profiles WHERE user_id=$1::text RETURNING user_id",[userId]);
      if(!result.rowCount)return res.status(404).json({error:"Profile not found."});
      await audit(req.user,"delete","profiles",userId,{scope:"profile_only",login_account_retained:true});
      return res.json({message:"Profile deleted. The STC login account and authentication data remain intact."});
    }catch(error){return sendError(res,error,400);}
  }
  if(resource==="students"){
    if(!(await staffCan(req,"students","delete")))return res.status(403).json({error:"Your staff role cannot delete student records."});
    const userId=clean(req.params.id);
    const directoryDelete=await authDatabasePool.query("DELETE FROM public.stc_directory_records WHERE id=$1 AND record_type='student' AND user_id IS NULL RETURNING id",[userId]);
    if(directoryDelete.rowCount){await audit(req.user,"delete","students",userId,{record_only:true});return res.json({message:"Standalone student record deleted."});}
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId))return res.status(400).json({error:"Invalid student account ID."});
    try{
      const result=await authDatabasePool.query("DELETE FROM public.stc_profiles WHERE user_id=$1::text AND account_type='student' RETURNING user_id,student_number",[userId]);
      if(!result.rowCount)return res.status(404).json({error:"Student record not found."});
      await audit(req.user,"delete","students",userId,{student_number:result.rows[0].student_number,scope:"student_profile_only",login_account_retained:true});
      return res.json({message:"Student record deleted. The STC login account and authentication data remain active."});
    }catch(error){return sendError(res,error,400);}
  }
  if(resource==="staff") return next();
  const deletable=new Set(["enquiries","projects","quotes","invoices","tickets","services","posts","portfolio","enrollments","certificates","awards","media"]);
  if(!table || !deletable.has(resource))return res.status(403).json({error:"Records in this section cannot be deleted from the dashboard."});
  if(!(await staffCan(req,resource,"delete")))return res.status(403).json({error:"Your role does not have delete permission for this section."});
  const id=Number(req.params.id);
  if(!Number.isInteger(id)||id<1)return res.status(400).json({error:"Invalid record ID."});
  if(resource==="media"){
    const existing=await db.from("stc_media").select("id,storage_key").eq("id",id).maybeSingle();
    if(existing.error)return sendError(res,existing.error,400);
    if(!existing.data)return res.status(404).json({error:"Media record not found."});
    if(existing.data.storage_key){
      const removed=await db.storage.from("stc-media").remove([existing.data.storage_key]);
      if(removed.error)return sendError(res,removed.error,400);
    }
    const removedRecord=await db.from("stc_media").delete().eq("id",id).select("id").maybeSingle();
    if(removedRecord.error)return sendError(res,removedRecord.error,400);
    await audit(req.user,"delete","media",id,{storage_removed:Boolean(existing.data.storage_key)});
    return res.json({message:"Media file and record deleted."});
  }
  const {data,error}=await db.from(table).delete().eq("id",id).select("id").maybeSingle();
  if(error)return sendError(res,error,400);
  if(!data)return res.status(404).json({error:"Record not found."});
  await audit(req.user,"delete",resource,id,{});
  res.json({message:"Record deleted."});
});
app.delete("/api/admin/staff/:id", requireStaff, async (req, res) => {
  if (req.staffRole !== "super_admin") return res.status(403).json({ error: "Only the CEO administrator can remove staff access." });
  const userId = clean(req.params.id);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId)) return res.status(400).json({ error: "Invalid staff account." });
  if (userId === req.user.id) return res.status(409).json({ error: "You cannot remove your own administrator access." });
  const { data, error } = await db.from("stc_staff_roles").delete().eq("user_id", userId).select("user_id,role").maybeSingle();
  if (error) return sendError(res, error, 400);
  if (!data) return res.status(404).json({ error: "Staff record not found." });
  await audit(req.user, "remove_staff_access", "staff", userId, { previous_role: data.role });
  return res.json({ message: "Staff access removed. The STC account itself was not deleted." });
});

app.post("/api/admin/media/upload", requireStaff, async (req, res) => {
  if (!(await staffCan(req, "media", "create"))) return res.status(403).json({ error: "Your staff role cannot upload media." });
  const title = clean(req.body?.title);
  const category = clean(req.body?.category) || "STC";
  const filename = clean(req.body?.filename);
  const contentType = clean(req.body?.content_type);
  const base64 = clean(req.body?.base64);
  const description = clean(req.body?.description);
  if (!title || title.length > 160 || !filename || filename.length > 255 || !base64 || !/^image\/(jpeg|png|webp|gif)$/.test(contentType) || category.length > 100 || description.length > 1200) {
    return res.status(400).json({ error: "Enter a title and category, a valid image, and a description within the allowed lengths." });
  }
  const bytes = Buffer.from(base64.replace(/^data:[^;]+;base64,/, ""), "base64");
  if (!bytes.length || bytes.length > 8 * 1024 * 1024) return res.status(400).json({ error: "Image must be smaller than 8 MB." });
  const extension = contentType.split("/")[1].replace("jpeg", "jpg");
  const key = "gallery/" + crypto.randomUUID() + "." + extension;
  const { error: uploadError } = await db.storage.from("stc-media").upload(key, bytes, { contentType, upsert: false });
  if (uploadError) return sendError(res, uploadError, 400);
  const { data, error } = await db.from("stc_media").insert({
    title, description, category, media_type: "image",
    storage_key: key, content_type: contentType,
    is_featured: req.body?.is_featured === true || req.body?.is_featured === "true",
    is_published: req.body?.is_published === undefined ? true : req.body?.is_published === true || req.body?.is_published === "true"
  }).select("*").single();
  if (error) { await db.storage.from("stc-media").remove([key]); return sendError(res, error, 500); }
  await audit(req.user, "upload", "media", data.id, { filename });
  res.status(201).json({
    item: { ...data, url: db.storage.from("stc-media").getPublicUrl(key).data.publicUrl }
  });
});
app.get("/api/admin/tickets/:id/messages", requireStaff, async (req, res) => {
  if (!(await staffCan(req, "tickets", "read"))) return res.status(403).json({ error: "Your staff role cannot access support tickets." });
  const { data, error } = await db.from("stc_messages").select("*")
    .eq("ticket_id", Number(req.params.id)).order("created_at");
  if (error) return sendError(res, error, 500);
  res.json({ messages: data || [] });
});
app.post("/api/admin/tickets/:id/messages", requireStaff, async (req, res) => {
  if (!(await staffCan(req, "tickets", "update"))) return res.status(403).json({ error: "Your staff role cannot reply to support tickets." });
  const message = clean(req.body?.message);
  if (!message || message.length > 4000) return res.status(400).json({ error: "Enter a message." });
  const { data: ticket } = await db.from("stc_tickets").select("id,client_user_id")
    .eq("id", Number(req.params.id)).maybeSingle();
  if (!ticket) return res.status(404).json({ error: "Ticket not found." });
  const { error } = await db.from("stc_messages").insert({
    ticket_id: ticket.id, sender_user_id: req.user.id, message
  });
  if (error) return sendError(res, error, 500);
  await db.from("stc_notifications").insert({
    user_id: ticket.client_user_id, title: "Support replied",
    body: "There is a new reply to your support ticket."
  });
  res.status(201).json({ message: "Reply sent." });
});

app.delete("/api/admin/posts/:id", requireStaff, async (req, res) => {
  if (!(await staffCan(req, "posts", "delete"))) return res.status(403).json({ error: "Your staff role cannot remove announcements." });
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: "Invalid post ID." });
  const { data, error } = await db.from("stc_posts").delete().eq("id", id).select("id").maybeSingle();
  if (error) return sendError(res, error, 400);
  if (!data) return res.status(404).json({ error: "Post not found." });
  await audit(req.user, "delete", "posts", id, {});
  res.json({ message: "Announcement removed." });
});

/* STC student accounts, training enrolments and bank-transfer verification */
app.patch("/api/account/profile", requireUser, async (req, res) => {
  const account_type = ["student", "client"].includes(req.body?.account_type) ? req.body.account_type : null;
  const full_name = clean(req.body?.full_name);
  const phone = clean(req.body?.phone);
  const institution = clean(req.body?.institution);
  const department = clean(req.body?.department);
  const company = clean(req.body?.company);
  const study_level = clean(req.body?.study_level);
  if (!account_type || !full_name || full_name.length > 120 || phone.length > 40 ||
      institution.length > 180 || department.length > 160 || study_level.length > 80 || company.length > 160) {
    return res.status(400).json({ error: "Enter valid account and profile details." });
  }
  const payload = { user_id: req.user.id, account_type, full_name, phone, institution, department, study_level, company };
  const { data: existing } = await db.from("stc_profiles").select("student_number")
    .eq("user_id", req.user.id).maybeSingle();
  if (account_type === "student" && !existing?.student_number) {
    payload.student_number = "STC-STU-" + crypto.randomUUID().slice(0, 8).toUpperCase();
  }
  const { error } = await db.from("stc_profiles").upsert(payload, { onConflict: "user_id" });
  if (error) return sendError(res, error, 400);
  await audit(req.user, "update_account_profile", "profiles", req.user.id, { account_type });
  res.json({ message: "Account profile saved.", account_type, student_number: payload.student_number || existing?.student_number || null });
});

app.post("/api/student/enrollments", requireUser, async (req, res) => {
  const { data: profile, error: profileError } = await db.from("stc_profiles").select("account_type")
    .eq("user_id", req.user.id).maybeSingle();
  if (profileError) return sendError(res, profileError, 500);
  if (profile?.account_type !== "student") return res.status(403).json({ error: "A student account is required." });

  const allowedProgrammes = new Set([
    "Basic Computer Training", "Microsoft Office Suite", "Web Development",
    "Programming Basics", "Graphic Design", "Digital Skills / ICT",
    "Data Analysis", "Virtual Assistant Training",
    "SIWES / Industrial Training (IT) Placement"
  ]);
  const course_name = clean(req.body?.course_name);
  const mode = clean(req.body?.mode);
  const institution = clean(req.body?.institution);
  const department = clean(req.body?.department);
  const study_level = clean(req.body?.study_level);
  const placement_duration = clean(req.body?.placement_duration);
  const start_date = clean(req.body?.start_date);
  if (!allowedProgrammes.has(course_name)) {
    return res.status(400).json({ error: "Select a valid programme from the STC training catalogue." });
  }
  if (!["Online", "Physical", "Hybrid"].includes(mode)) {
    return res.status(400).json({ error: "Select a valid learning mode." });
  }
  if (!institution || institution.length > 180 || !department || department.length > 160 ||
      !study_level || study_level.length > 80 || placement_duration.length > 80) {
    return res.status(400).json({ error: "Complete your institution, department and study level. Check the field length limits." });
  }
  let normalizedStartDate = null;
  if (start_date) {
    const parsed = new Date(start_date + "T00:00:00.000Z");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start_date) || !Number.isFinite(parsed.getTime()) ||
        parsed.toISOString().slice(0, 10) !== start_date) {
      return res.status(400).json({ error: "Enter a valid preferred start date." });
    }
    normalizedStartDate = start_date;
  }
  const { data, error } = await db.from("stc_training_enrollments").insert({
    user_id: req.user.id, course_name, mode, institution, department, study_level,
    placement_duration: placement_duration || null, start_date: normalizedStartDate
  }).select("*").single();
  if (error) return sendError(res, error, 400);
  await audit(req.user, "submit_training_enrollment", "training_enrollments", data.id, { course_name });
  try {
    await sendStcEmail({
      to: adminEmail || "stanleytechconnect@gmail.com",
      subject: "New STC training application: " + course_name,
      text: [
        "New STC training / SIWES application",
        "",
        "Applicant: " + clean(req.user.name || req.user.email),
        "Email: " + clean(req.user.email),
        "Programme: " + course_name,
        "Mode: " + mode,
        "Institution: " + institution,
        "Department: " + department,
        "Study level: " + study_level,
        "Placement duration: " + (placement_duration || "Not provided"),
        "Start date: " + (normalizedStartDate || "Not provided"),
        "Application ID: " + data.id
      ].join("\\n"),
      replyTo: clean(req.user.email)
    });
  } catch (emailError) {
    console.error("STC training application email failed:", emailError.message);
  }
  res.status(201).json({ enrollment: data, message: "Your training application has been submitted for review." });
});

app.get("/api/public/payment-settings", async (_req, res) => {
  const { data, error } = await db.from("stc_payment_settings")
    .select("bank_name,account_name,account_number,transfer_instructions").eq("id", 1).maybeSingle();
  if (error) return sendError(res, error, 500);
  res.json({ settings: data || null });
});

app.post("/api/client/invoices/:id/bank-transfer", requireUser, async (req, res) => {
  const invoiceId = Number(req.params.id);
  const transaction_reference = clean(req.body?.transaction_reference);
  const base64 = clean(req.body?.receipt_base64);
  const filename = clean(req.body?.filename);
  const contentType = clean(req.body?.content_type);
  if (!Number.isSafeInteger(invoiceId) || invoiceId < 1 || !transaction_reference ||
      transaction_reference.length > 120 || !base64 ||
      !["image/jpeg","image/png","image/webp","application/pdf"].includes(contentType)) {
    return res.status(400).json({ error: "Provide the transfer reference and a JPG, PNG, WEBP or PDF receipt." });
  }
  const { data: invoice } = await db.from("stc_invoices").select("*")
    .eq("id", invoiceId).eq("client_user_id", req.user.id).maybeSingle();
  if (!invoice) return res.status(404).json({ error: "Invoice not found." });
  if (["paid","cancelled","void","voided"].includes(String(invoice.status||"").toLowerCase())) return res.status(409).json({ error: "This invoice is not available for payment." });
  const bytes = Buffer.from(base64.replace(/^data:[^;]+;base64,/, ""), "base64");
  if (!bytes.length || bytes.length > 5 * 1024 * 1024) return res.status(400).json({ error: "Receipt must be smaller than 5 MB." });
  const amount = Number(req.body?.amount);
  const { data: paidRows } = await db.from("stc_payments").select("amount").eq("invoice_id", invoice.id).eq("status", "success");
  const alreadyPaid = (paidRows || []).reduce((sum, row) => sum + Number(row.amount || 0), 0);
  const outstanding = Math.max(0, Number(invoice.amount) - alreadyPaid);
  if (!Number.isFinite(amount) || amount <= 0 || amount > Number(invoice.amount) || amount > outstanding + 0.01) {
    return res.status(400).json({ error: "Enter a valid payment amount not exceeding the invoice balance." });
  }
  const key = "receipts/" + req.user.id + "/" + crypto.randomUUID() + (contentType === "application/pdf" ? ".pdf" : contentType === "image/png" ? ".png" : contentType === "image/webp" ? ".webp" : ".jpg");
  const { error: uploadError } = await db.storage.from("stc-payment-receipts").upload(key, bytes, { contentType, upsert: false });
  if (uploadError) return sendError(res, uploadError, 400);
  const reference = "STC-BT-" + crypto.randomUUID().replace(/-/g, "").slice(0, 18).toUpperCase();
  const { data, error } = await db.from("stc_payments").insert({
    invoice_id: invoice.id, client_user_id: req.user.id, reference, amount,
    currency: invoice.currency || "NGN", method: "bank_transfer",
    status: "pending_verification", receipt_key: key,
    transaction_reference, receipt_submitted_at: new Date().toISOString(), notes: filename.slice(0,160)
  }).select("id,reference,amount,currency,status,created_at").single();
  if (error) {
    await db.storage.from("stc-payment-receipts").remove([key]);
    return sendError(res, error, 400);
  }
  await db.from("stc_notifications").insert({
    user_id: req.user.id, title: "Transfer receipt received",
    body: "Your transfer receipt " + reference + " is awaiting STC finance verification."
  });
  res.status(201).json({ payment: data, message: "Receipt submitted. Your payment will be confirmed after STC checks the bank account." });
});

app.get("/api/admin/payment-settings", requireStaff, async (req, res) => {
  if (!(await staffCan(req, "payments", "read"))) return res.status(403).json({ error: "Finance access is required." });
  const { data, error } = await db.from("stc_payment_settings").select("*").eq("id",1).maybeSingle();
  if (error) return sendError(res, error, 500);
  res.json({ settings: data || {} });
});
app.put("/api/admin/payment-settings", requireStaff, async (req, res) => {
  if (!(await staffCan(req, "payments", "update"))) return res.status(403).json({ error: "Finance update permission is required." });
  const bank_name = clean(req.body?.bank_name);
  const account_name = clean(req.body?.account_name);
  const account_number = clean(req.body?.account_number);
  const transfer_instructions = clean(req.body?.transfer_instructions);
  if (bank_name.length > 100 || account_name.length > 120 || (account_number && !/^\d{10}$/.test(account_number)) || transfer_instructions.length > 800) {
    return res.status(400).json({ error: "Check the bank details. Nigerian account numbers must contain 10 digits." });
  }
  const { data, error } = await db.from("stc_payment_settings").upsert({
    id:1, bank_name:bank_name || null, account_name:account_name || null,
    account_number:account_number || null, transfer_instructions:transfer_instructions || null,
    updated_by:req.user.id, updated_at:new Date().toISOString()
  }, { onConflict:"id" }).select("*").single();
  if (error) return sendError(res, error, 400);
  await audit(req.user, "update_bank_transfer_settings", "payment_settings", 1, { bank_name, account_name, account_number: account_number ? "updated" : "empty" });
  res.json({ settings:data, message:"Bank transfer settings saved." });
});
app.get("/api/admin/payments/:id/receipt", requireStaff, async (req, res) => {
  if (!(await staffCan(req, "payments", "read"))) return res.status(403).json({ error: "Finance access is required." });
  const { data: payment } = await db.from("stc_payments").select("receipt_key")
    .eq("id", Number(req.params.id)).maybeSingle();
  if (!payment?.receipt_key) return res.status(404).json({ error: "Receipt not found." });
  const { data, error } = await db.storage.from("stc-payment-receipts").createSignedUrl(payment.receipt_key, 300);
  if (error) return sendError(res, error, 500);
  res.json({ url:data.signedUrl, expires_in:300 });
});
app.post("/api/admin/payments/:id/verify", requireStaff, async (req, res) => {
  if (!(await staffCan(req, "payments", "update"))) return res.status(403).json({ error: "Finance update permission is required." });
  const id = Number(req.params.id);
  const decision = clean(req.body?.decision);
  const rejection_reason = clean(req.body?.rejection_reason);
  if (!Number.isSafeInteger(id) || id < 1 || !["approve","reject"].includes(decision)) return res.status(400).json({ error: "Invalid verification action." });
  const { data: payment } = await db.from("stc_payments").select("*").eq("id",id).maybeSingle();
  if (!payment || payment.method !== "bank_transfer") return res.status(404).json({ error: "Bank transfer payment not found." });
  if (payment.status !== "pending_verification") return res.status(409).json({ error: "This payment has already been reviewed." });
  if (decision === "reject" && !rejection_reason) return res.status(400).json({ error: "Give a reason for rejecting this receipt." });
  const nextStatus = decision === "approve" ? "success" : "rejected";
  const { data, error } = await db.from("stc_payments").update({
    status:nextStatus, verified_by:req.user.id,
    verified_at:new Date().toISOString(),
    rejection_reason:decision === "reject" ? rejection_reason.slice(0,500) : null
  }).eq("id",id).eq("status","pending_verification").select("*").maybeSingle();
  if (error) return sendError(res,error,400);
  if (!data) return res.status(409).json({ error:"Payment was already reviewed." });
  if (decision === "approve" && payment.invoice_id) {
    try { await syncInvoicePaymentStatus(payment.invoice_id,payment.client_user_id); }
    catch(syncError){ return sendError(res,syncError,500); }
  }
  await db.from("stc_notifications").insert({
    user_id:payment.client_user_id,
    title:decision === "approve" ? "Bank transfer verified" : "Receipt needs attention",
    body:decision === "approve" ? "Your bank transfer " + payment.reference + " has been confirmed." : "Your receipt was not verified: " + rejection_reason
  });
  await audit(req.user, decision === "approve" ? "verify_bank_transfer" : "reject_bank_transfer", "payments", id, { reference:payment.reference });
  res.json({ payment:data, message:decision === "approve" ? "Payment verified." : "Receipt rejected." });
});

app.post("/api/admin/profiles/:id/status", requireStaff, async (req,res) => {
  if (req.staffRole !== "super_admin") return res.status(403).json({error:"Only the Super Admin can change account access."});
  const userId=clean(req.params.id), status=clean(req.body?.status), reason=clean(req.body?.reason).slice(0,500);
  if (!/^[0-9a-f-]{36}$/i.test(userId)) return res.status(400).json({error:"Invalid account identifier."});
  if (!["active","suspended","locked"].includes(status)) return res.status(400).json({error:"Choose Active, Suspended or Locked."});
  if (userId===req.user.id) return res.status(400).json({error:"You cannot change your own Super Admin status."});
  try {
    const account=await authDatabasePool.query('SELECT id,email FROM auth."user" WHERE id=$1 LIMIT 1',[userId]);
    if (!account.rows[0]) return res.status(404).json({error:"Account not found."});
    if (adminEmail && clean(account.rows[0].email).toLowerCase()===adminEmail) return res.status(403).json({error:"The primary Super Admin account is protected."});
    await authDatabasePool.query("INSERT INTO public.stc_account_controls (user_id,status,reason,updated_by,updated_at) VALUES ($1,$2,$3,$4,NOW()) ON CONFLICT (user_id) DO UPDATE SET status=EXCLUDED.status,reason=EXCLUDED.reason,updated_by=EXCLUDED.updated_by,updated_at=NOW()",[userId,status,reason||null,req.user.id]);
    await audit(req.user,"account_status_"+status,"profiles",userId,{email:account.rows[0].email,reason});
    res.json({message:"Account status updated.",status});
  } catch(error) { return sendError(res,error,500); }
});

async function ensureDirectoryRecordSchema() {
  await authDatabasePool.query("CREATE TABLE IF NOT EXISTS public.stc_directory_records (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), record_type TEXT NOT NULL CHECK (record_type IN ('profile','student','client')), user_id UUID NULL REFERENCES auth.\"user\"(id) ON DELETE SET NULL, full_name TEXT NOT NULL, email TEXT, phone TEXT, company TEXT, institution TEXT, department TEXT, study_level TEXT, student_number TEXT, created_by UUID, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), CONSTRAINT stc_directory_records_student_number_unique UNIQUE (student_number))");
  await authDatabasePool.query("ALTER TABLE public.stc_directory_records ADD COLUMN IF NOT EXISTS account_type TEXT");
  await authDatabasePool.query("CREATE UNIQUE INDEX IF NOT EXISTS stc_directory_records_type_user_unique ON public.stc_directory_records(record_type,user_id) WHERE user_id IS NOT NULL");
  await authDatabasePool.query("CREATE INDEX IF NOT EXISTS stc_directory_records_type_created_idx ON public.stc_directory_records(record_type,created_at DESC)");
}
app.use("/api", (_req, res) => res.status(404).json({ error: "API route not found." }));
app.get("/{*splat}", (_req, res) => res.sendFile(path.join(PUBLIC_DIR, "index.html")));
ensureStaffPermissionSchema().then(async () => {
  await ensureSupportTicketSchema();
  await authDatabasePool.query("CREATE TABLE IF NOT EXISTS public.stc_account_controls (user_id TEXT PRIMARY KEY,status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','locked')),reason TEXT,updated_by TEXT,updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())");
  await ensureDirectoryRecordSchema();
  await authDatabasePool.query("ALTER TABLE public.stc_certificates ADD COLUMN IF NOT EXISTS period_start_date DATE");
  await authDatabasePool.query("ALTER TABLE public.stc_certificates ADD COLUMN IF NOT EXISTS period_end_date DATE");
  await authDatabasePool.query("ALTER TABLE public.stc_certificates ALTER COLUMN user_id DROP NOT NULL");
  await authDatabasePool.query("ALTER TABLE public.stc_certificates ADD COLUMN IF NOT EXISTS recipient_email TEXT");
  await authDatabasePool.query("ALTER TABLE public.stc_certificates ADD COLUMN IF NOT EXISTS recipient_organisation TEXT");
  await authDatabasePool.query("ALTER TABLE public.stc_certificates ADD COLUMN IF NOT EXISTS payment_status TEXT NOT NULL DEFAULT 'not_required'");
  await authDatabasePool.query("ALTER TABLE public.stc_certificates ADD COLUMN IF NOT EXISTS payment_amount NUMERIC(12,2)");
  await authDatabasePool.query("ALTER TABLE public.stc_certificates ADD COLUMN IF NOT EXISTS payment_currency TEXT");
  await authDatabasePool.query("ALTER TABLE public.stc_certificates ADD COLUMN IF NOT EXISTS payment_reference TEXT");
  await authDatabasePool.query("ALTER TABLE public.stc_certificates ADD COLUMN IF NOT EXISTS payment_verified_by TEXT");
  await authDatabasePool.query("ALTER TABLE public.stc_certificates ADD COLUMN IF NOT EXISTS payment_verified_at TIMESTAMPTZ");
  await authDatabasePool.query("ALTER TABLE public.stc_certificates ADD COLUMN IF NOT EXISTS payment_receipt_key TEXT");
  await authDatabasePool.query("ALTER TABLE public.stc_certificates ADD COLUMN IF NOT EXISTS payment_receipt_name TEXT");
  await authDatabasePool.query("ALTER TABLE public.stc_awards ADD COLUMN IF NOT EXISTS award_level TEXT NOT NULL DEFAULT 'Standard'");
  await authDatabasePool.query("ALTER TABLE public.stc_awards ADD COLUMN IF NOT EXISTS award_scope TEXT NOT NULL DEFAULT 'Individual'");
  await authDatabasePool.query("ALTER TABLE public.stc_awards ADD COLUMN IF NOT EXISTS award_period TEXT");
  await authDatabasePool.query("ALTER TABLE public.stc_awards ADD COLUMN IF NOT EXISTS achievement_date DATE");
  await authDatabasePool.query("ALTER TABLE public.stc_awards ADD COLUMN IF NOT EXISTS recipient_role TEXT");
  await authDatabasePool.query("ALTER TABLE public.stc_awards ADD COLUMN IF NOT EXISTS award_year INTEGER NOT NULL DEFAULT EXTRACT(YEAR FROM NOW())::INTEGER");
  await authDatabasePool.query("ALTER TABLE public.stc_awards ADD COLUMN IF NOT EXISTS award_criteria TEXT");
  await authDatabasePool.query("ALTER TABLE public.stc_projects ADD COLUMN IF NOT EXISTS project_reference TEXT");
  await authDatabasePool.query("ALTER TABLE public.stc_projects ADD COLUMN IF NOT EXISTS priority TEXT NOT NULL DEFAULT 'normal'");
  await authDatabasePool.query("ALTER TABLE public.stc_projects ADD COLUMN IF NOT EXISTS budget_amount NUMERIC(12,2)");
  await authDatabasePool.query("ALTER TABLE public.stc_projects ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'NGN'");
  await authDatabasePool.query("ALTER TABLE public.stc_projects ADD COLUMN IF NOT EXISTS project_manager TEXT");
  await authDatabasePool.query("ALTER TABLE public.stc_projects ADD COLUMN IF NOT EXISTS assigned_team TEXT");
  await authDatabasePool.query("ALTER TABLE public.stc_projects ADD COLUMN IF NOT EXISTS deliverables TEXT");
  await authDatabasePool.query("ALTER TABLE public.stc_projects ADD COLUMN IF NOT EXISTS internal_notes TEXT");
  await authDatabasePool.query("ALTER TABLE public.stc_projects ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()");
  await authDatabasePool.query("UPDATE public.stc_projects SET project_reference = 'STC-PRJ-' || TO_CHAR(COALESCE(created_at,NOW()), 'YYYY') || '-' || LPAD(id::text, 6, '0') WHERE project_reference IS NULL");
  await authDatabasePool.query("CREATE UNIQUE INDEX IF NOT EXISTS stc_projects_reference_uidx ON public.stc_projects(project_reference) WHERE project_reference IS NOT NULL");
  await authDatabasePool.query("ALTER TABLE public.stc_quotes ADD COLUMN IF NOT EXISTS scope_of_work TEXT");
  await authDatabasePool.query("ALTER TABLE public.stc_quotes ADD COLUMN IF NOT EXISTS payment_terms TEXT");
  await authDatabasePool.query("ALTER TABLE public.stc_quotes ADD COLUMN IF NOT EXISTS terms_conditions TEXT");
  await authDatabasePool.query("ALTER TABLE public.stc_quotes ADD COLUMN IF NOT EXISTS subtotal NUMERIC(12,2)");
  await authDatabasePool.query("ALTER TABLE public.stc_quotes ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(12,2) NOT NULL DEFAULT 0");
  await authDatabasePool.query("ALTER TABLE public.stc_quotes ADD COLUMN IF NOT EXISTS tax_rate NUMERIC(6,3) NOT NULL DEFAULT 0");
  await authDatabasePool.query("ALTER TABLE public.stc_quotes ADD COLUMN IF NOT EXISTS tax_amount NUMERIC(12,2) NOT NULL DEFAULT 0");
  await authDatabasePool.query("ALTER TABLE public.stc_quotes ADD COLUMN IF NOT EXISTS sent_at TIMESTAMPTZ");
  await authDatabasePool.query("ALTER TABLE public.stc_quotes ADD COLUMN IF NOT EXISTS accepted_at TIMESTAMPTZ");
  await authDatabasePool.query("ALTER TABLE public.stc_quotes ADD COLUMN IF NOT EXISTS rejected_at TIMESTAMPTZ");
  await authDatabasePool.query("CREATE INDEX IF NOT EXISTS stc_quotes_reference_idx ON public.stc_quotes(reference)");

  app.listen(PORT, () => console.log("Stanley Tech Connect platform listening on " + PORT));
}).catch(error => {
  console.error("STC staff permission schema initialization failed:", error);
  process.exit(1);
});
