(() => {
  const rootId = "accountRoot";
  const $ = (selector, root = document) => root.querySelector(selector);
  const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
  const token = () => "";
  const saveSession = () => {};
  const clearSession = () => {
    fetch("/api/better-auth/sign-out", { method:"POST", credentials:"same-origin" }).catch(() => {});
  };
  async function request(url, options = {}) {
    const headers = { "Content-Type":"application/json", ...(options.headers || {}) };
    const response = await fetch(url, { ...options, headers, credentials:"same-origin" });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(data.error || data.message || "The request could not be completed.");
      error.status = response.status;
      throw error;
    }
    return data;
  }
  function root() {
    let el = document.getElementById(rootId);
    if (!el) {
      el = document.createElement("main");
      el.id = rootId;
      el.className = "stc-account-root hidden";
      document.body.insertBefore(el, document.getElementById("siteFooter"));
    }
    return el;
  }
  function showAccount(markup) {
    $("#publicSite")?.classList.add("hidden");
    $("#pageView")?.classList.add("hidden");
    $("#siteHeader")?.classList.add("hidden");
    $("#stcAnnouncementBar")?.classList.add("hidden");
    $("#siteFooter")?.classList.add("hidden");
    root().classList.remove("hidden");
    root().innerHTML = markup;
    window.scrollTo({ top:0, behavior:"instant" });
  }
  function shell(content, title = "Your STC account") {
    return '<div class="stc-auth-shell"><aside class="stc-auth-aside"><a class="stc-auth-brand" href="#home"><img src="/assets/logo.png" alt="STC"><span>STANLEY TECH CONNECT</span></a><div class="stc-auth-aside-copy"><span class="stc-auth-kicker">YOUR DIGITAL WORKSPACE</span><h1>Learn. Build.<br><em>Move forward.</em></h1><p>One secure place to manage your training, projects, services and progress with Stanley Tech Connect.</p><div class="stc-auth-aside-points"><span>✓ Practical learning and support</span><span>✓ Projects and service updates</span><span>✓ Secure account access</span></div></div><small class="stc-auth-copyright">© '+new Date().getFullYear()+' Stanley Tech Connect</small></aside><section class="stc-auth-main"><div class="stc-auth-card">'+content+'</div><a class="stc-auth-back" href="#home">← Back to public website</a></section></div>';
  }
  function authTabs(active) {
    return '<div class="stc-auth-tabs"><a class="'+(active==="login"?"active":"")+'" href="#account/login">Sign in</a><a class="'+(active==="register"?"active":"")+'" href="#account/register">Create account</a></div>';
  }
  function field(label, name, type, placeholder, extra = "") {
    return '<label class="stc-field">'+label+'<input name="'+name+'" type="'+type+'" placeholder="'+placeholder+'" '+extra+'></label>';
  }
  function status(id) { return '<p class="stc-account-status" id="'+id+'" aria-live="polite"></p>'; }
  function setStatus(id, message, bad = false) {
    const el = $("#"+id);
    if (!el) return;
    el.textContent = message;
    el.classList.toggle("is-error", bad);
    el.classList.toggle("is-success", !bad && Boolean(message));
  }
  function bindForm(id, callback) {
    const form = $("#"+id);
    if (!form) return;
    form.addEventListener("submit", async event => {
      event.preventDefault();
      const button = $("button[type=submit]", form);
      if (button) { button.disabled = true; button.dataset.label = button.textContent; button.textContent = "Please wait…"; }
      try { await callback(new FormData(form), form); }
      catch (error) { setStatus(id+"Status", error.message || "Something went wrong.", true); }
      finally { if (button) { button.disabled = false; button.textContent = button.dataset.label || "Submit"; } }
    });
  }
  function renderLogin() {
    showAccount(shell(
      '<span class="stc-auth-kicker">WELCOME BACK</span><h2>Sign in to your account</h2><p class="stc-auth-subtitle">Access your STC workspace securely.</p>'+authTabs("login")+
      '<form id="stcLoginForm" class="stc-auth-form">'+field("Email address","email","email","name@example.com",'required autocomplete="email"')+field("Password","password","password","Enter your password",'required autocomplete="current-password"')+
      '<div class="stc-auth-inline"><a href="#account/forgot-password">Forgot password?</a></div><button class="stc-auth-submit" type="submit">Sign in to STC <span>→</span></button>'+status("stcLoginFormStatus")+'</form><p class="stc-auth-footnote">New to STC? <a href="#account/register">Create an account</a></p>'
    ));
    bindForm("stcLoginForm", async data => {
      await request("/api/better-auth/sign-in/email", { method:"POST", body:JSON.stringify({ email:data.get("email"), password:data.get("password"), rememberMe:true }) });
      const me = await request("/api/auth/me");
      const role = me.role || "client";
      location.hash = role === "super_admin" ? "#dashboard/admin" : role === "student" ? "#dashboard/student" : role === "client" ? "#dashboard/client" : "#dashboard/staff";
    });
  }
  function renderRegister() {
    showAccount(shell(
      '<span class="stc-auth-kicker">JOIN THE STC COMMUNITY</span><h2>Create your account</h2><p class="stc-auth-subtitle">Choose the account that matches how you work with STC.</p>'+authTabs("register")+
      '<form id="stcRegisterForm" class="stc-auth-form">'+field("Full name","full_name","text","Your full name",'required maxlength="120" autocomplete="name"')+field("Email address","email","email","name@example.com",'required autocomplete="email"')+field("Phone number","phone","tel","+234…",'maxlength="40" autocomplete="tel"')+
      '<label class="stc-field">Account type<select name="account_type" id="stcAccountType" required><option value="student">Student / Trainee</option><option value="client">Client</option></select></label>'+
      '<div id="stcStudentFields">'+field("Institution","institution","text","School or institution",'required maxlength="180"')+field("Department","department","text","Department or course",'required maxlength="160"')+field("Study level","study_level","text","e.g. ND, HND, Undergraduate",'required maxlength="80"')+'</div>'+
      '<div id="stcClientFields" class="hidden">'+field("Company / Organisation","company","text","Optional",'maxlength="160"')+'</div>'+
      field("Create password","password","password","At least 10 characters",'required minlength="10" maxlength="128" autocomplete="new-password"')+
      '<p class="stc-auth-hint">Use at least 10 characters. Staff accounts are created or assigned by an STC administrator.</p><button class="stc-auth-submit" type="submit">Create my account <span>→</span></button>'+status("stcRegisterFormStatus")+'</form><p class="stc-auth-footnote">Already registered? <a href="#account/login">Sign in</a></p>'
    ));
    const type = $("#stcAccountType");
    const sync = () => {
      const student = type.value === "student";
      $("#stcStudentFields").classList.toggle("hidden", !student);
      $("#stcClientFields").classList.toggle("hidden", student);
      ["institution","department","study_level"].forEach(name => { const input=$('[name="'+name+'"]'); if(input) input.required=student; });
    };
    type.addEventListener("change", sync); sync();
    bindForm("stcRegisterForm", async data => {
      const profile = Object.fromEntries(data.entries());
      await request("/api/better-auth/sign-up/email", { method:"POST", body:JSON.stringify({
        name:profile.full_name, email:profile.email, password:profile.password, callbackURL:location.origin + "/"
      }) });
      await request("/api/account/profile", { method:"POST", body:JSON.stringify(profile) });
      setStatus("stcRegisterFormStatus", "Your STC account has been created successfully.");
      setTimeout(() => location.hash = profile.account_type === "student" ? "#dashboard/student" : "#dashboard/client", 900);
    });
  }
  function renderForgot() {
    showAccount(shell(
      '<span class="stc-auth-kicker">ACCOUNT RECOVERY</span><h2>Forgot your password?</h2><p class="stc-auth-subtitle">Enter the email address linked to your STC account. We’ll send a secure reset link if an account exists.</p><form id="stcForgotForm" class="stc-auth-form">'+field("Email address","email","email","name@example.com",'required autocomplete="email"')+'<button class="stc-auth-submit" type="submit">Send reset link <span>→</span></button>'+status("stcForgotFormStatus")+'</form><p class="stc-auth-footnote"><a href="#account/login">← Back to sign in</a></p>'
    ));
    bindForm("stcForgotForm", async data => {
      const result = await request("/api/better-auth/request-password-reset", { method:"POST", body:JSON.stringify({ email:data.get("email"), redirectTo:location.origin + "/#account/reset-password" }) });
      setStatus("stcForgotFormStatus", result.message);
    });
  }
  function recoveryToken() {
    const queryToken = new URLSearchParams(location.search).get("token");
    const hash = location.hash.replace(/^#/,"");
    const hashParams = new URLSearchParams(hash.includes("?") ? hash.slice(hash.indexOf("?") + 1) : "");
    return queryToken || hashParams.get("token") || "";
  }
  function renderReset() {
    const recovery = recoveryToken();
    showAccount(shell(
      '<span class="stc-auth-kicker">SECURE ACCOUNT RECOVERY</span><h2>Set a new password</h2><p class="stc-auth-subtitle">Choose a new password for your STC account.</p>'+
      (recovery ? '<form id="stcResetForm" class="stc-auth-form">'+field("New password","password","password","At least 10 characters",'required minlength="10" maxlength="128" autocomplete="new-password"')+field("Confirm new password","confirm_password","password","Enter it again",'required minlength="10" maxlength="128" autocomplete="new-password"')+'<button class="stc-auth-submit" type="submit">Update password <span>→</span></button>'+status("stcResetFormStatus")+'</form>' : '<div class="stc-auth-notice">This reset link is missing or has expired. Request a new password-reset email to continue.</div><a class="stc-auth-submit stc-auth-link-button" href="#account/forgot-password">Request a new reset link</a>')+
      '<p class="stc-auth-footnote"><a href="#account/login">Return to sign in</a></p>'
    ));
    bindForm("stcResetForm", async data => {
      if (data.get("password") !== data.get("confirm_password")) throw new Error("The passwords do not match.");
      const result = await request("/api/better-auth/reset-password", { method:"POST", body:JSON.stringify({ newPassword:data.get("password"), token:recovery }) });
      history.replaceState(null, "", location.pathname);
      clearSession();
      setStatus("stcResetFormStatus", result.message + " You can now sign in.");
      setTimeout(() => location.hash = "#account/login", 1600);
    });
  }
  function renderChangePassword() {
    showAccount(shell(
      '<span class="stc-auth-kicker">ACCOUNT SECURITY</span><h2>Change password</h2><p class="stc-auth-subtitle">Confirm your current password before choosing a new one.</p><form id="stcChangeForm" class="stc-auth-form">'+field("Current password","current_password","password","Enter your current password",'required autocomplete="current-password"')+field("New password","password","password","At least 10 characters",'required minlength="10" maxlength="128" autocomplete="new-password"')+field("Confirm new password","confirm_password","password","Enter it again",'required minlength="10" maxlength="128" autocomplete="new-password"')+'<button class="stc-auth-submit" type="submit">Save new password <span>→</span></button>'+status("stcChangeFormStatus")+'</form><p class="stc-auth-footnote"><a href="#dashboard">← Back to dashboard</a></p>'
    ));
    bindForm("stcChangeForm", async data => {
      if (data.get("password") !== data.get("confirm_password")) throw new Error("The passwords do not match.");
      const result = await request("/api/better-auth/change-password", { method:"POST", body:JSON.stringify({ currentPassword:data.get("current_password"), newPassword:data.get("password"), revokeOtherSessions:true }) });
      setStatus("stcChangeFormStatus", result.message);
    });
  }
  const staffResources = {
    manager:["enquiries","projects","quotes","invoices","payments","tickets","services","posts","portfolio","media","profiles","clients","students","enrollments","certificates","awards"],
    project_manager:["enquiries","projects","tickets"],
    finance:["quotes","invoices","payments"],
    support:["enquiries","tickets"],
    content_editor:["services","posts","portfolio","media"]
  };
  const roleNames = { super_admin:"Administrator",manager:"Operations Manager",project_manager:"Project Manager",finance:"Finance Officer",support:"Customer Support",content_editor:"Content Editor",student:"Student",client:"Client" };
  let staffRoleDefinitions = [];
  const resourceNames = { staff:"Staff & Permissions", profiles:"User Profiles", clients:"Client Management", students:"Student Management", enquiries:"Enquiries",projects:"Projects",quotes:"Quotes",invoices:"Invoices",payments:"Payments",tickets:"Support Tickets",services:"Services",posts:"Posts",portfolio:"Portfolio",media:"Media",enrollments:"Training Enrolments",certificates:"Certificates",awards:"Awards" };
  function metric(label,value) { return '<article class="stc-dash-metric"><small>'+esc(label)+'</small><strong>'+esc(value ?? 0)+'</strong></article>'; }

  const adminNavGroups = [
    ["Overview", [["Overview", ""]]],
    ["People & learning", [["Staff & permissions","staff"],["User profiles","profiles"],["Student management","students"],["Client management","clients"],["Training enrolments","enrollments"],["Certificates","certificates"],["Awards","awards"]]],
    ["Business operations", [["Enquiries","enquiries"],["Projects","projects"],["Quotes","quotes"],["Invoices","invoices"],["Payments","payments"],["Support tickets","tickets"]]],
    ["Website & content", [["Services","services"],["Posts & announcements","posts"],["Portfolio","portfolio"],["Media library","media"]]]
  ];
  function adminSidebar(active) {
    return '<nav class="stc-admin-side-nav" aria-label="Administrator navigation">' +
      adminNavGroups.map(([group, links]) => '<section class="stc-admin-side-group"><h3>'+esc(group)+'</h3>' +
        links.map(([label, resource]) => {
          const href = resource ? '#dashboard/admin/'+resource : '#dashboard/admin';
          const selected = (resource || '') === active;
          return '<a href="'+href+'"'+(selected?' aria-current="page" class="is-active"':'')+'>'+esc(label)+'<span>›</span></a>';
        }).join('') + '</section>').join('') +
      '<div class="stc-admin-side-foot"><span>STC ADMINISTRATION</span><small>Secure management workspace</small></div></nav>';
  }
  function adminLayoutStart(role, active) {
    return role === "super_admin" ? '<div class="stc-admin-layout"><button type="button" class="stc-admin-mobile-toggle" id="stcAdminNavToggle" aria-controls="stcAdminSidebar" aria-expanded="false"><span aria-hidden="true">☰</span> Dashboard menu</button><aside class="stc-admin-sidebar" id="stcAdminSidebar">'+adminSidebar(active)+'</aside>' : '';
  }
  function adminLayoutEnd(role) {
    return role === "super_admin" ? '</div>' : '';
  }

  const adminChartPalette = ["#087fa9","#21a6b4","#67c6bb","#f0ad4e","#7586d8","#e17c91","#4d9c83","#9b8bd3"];
  function adminChartPanel(title, values, key = "chart", defaultType = "bar", suffix = "", allowLine = false) {
    const entries = Object.entries(values || {}).map(([label,value])=>[label,Number(value)||0]).sort((a,b)=>key==="monthly"?(Date.parse(a[0])-Date.parse(b[0])||a[0].localeCompare(b[0])):a[0].localeCompare(b[0]));
    const preference = (()=>{try{return JSON.parse(localStorage.getItem("stcAdminDashboardPrefs")||"{}")}catch{return {}}})();
    const allowedTypes = allowLine ? ["bar","donut","line"] : ["bar","donut"];
    const type = allowedTypes.includes(preference.types?.[key])?preference.types[key]:defaultType;
    const hidden = preference.hidden?.includes(key);
    return '<section class="stc-dash-panel stc-admin-chart" data-chart-key="'+esc(key)+'" data-chart-values="'+esc(JSON.stringify(entries))+'" data-chart-suffix="'+esc(suffix)+'" '+(hidden?'hidden':'')+'><div class="stc-admin-panel-heading"><div><span class="stc-admin-eyebrow">LIVE RECORD INSIGHTS</span><h3>'+esc(title)+'</h3></div><div class="stc-admin-chart-tools"><span>'+entries.length+' categories</span><label class="stc-admin-chart-setting">View <select data-chart-type aria-label="Chart type for '+esc(title)+'"><option value="bar" '+(type==="bar"?"selected":"")+'>Bar</option><option value="donut" '+(type==="donut"?"selected":"")+'>Donut</option>'+(allowLine?'<option value="line" '+(type==="line"?"selected":"")+'>Trend line</option>':'')+'</select></label><label class="stc-admin-chart-hide"><input type="checkbox" data-chart-visible '+(!hidden?"checked":"")+'> Show</label></div></div><div class="stc-admin-chart-visual" aria-live="polite"></div></section>';
  }
  function bindSuperAdminProfile() {
    const trigger=$("#stcAdminProfileButton"), modal=$("#stcAdminProfileModal");
    if(!trigger||!modal)return;
    const close=()=>modal.classList.add("hidden");
    trigger.addEventListener("click",async()=>{
      modal.classList.remove("hidden");
      const body=$("#stcAdminProfileBody",modal);
      body.innerHTML='<p class="stc-dash-empty">Loading administrator profile…</p>';
      try {
        const result=await request("/api/admin/me/profile"),p=result.profile||{};
        const avatar=p.image?'<img src="'+esc(p.image)+'" alt="Administrator profile photo">':'<span>'+esc((p.name||"A").trim().charAt(0).toUpperCase())+'</span>';
        body.innerHTML='<div class="stc-own-profile-hero"><div class="stc-own-profile-avatar" id="stcOwnProfileAvatar">'+avatar+'</div><div><span class="stc-auth-kicker">SUPER ADMINISTRATOR</span><h3>'+esc(p.name||"Administrator")+'</h3><p>'+esc(p.email||"")+'</p></div></div><form id="stcOwnProfileForm" class="stc-own-profile-form"><label>Full name<input name="name" required maxlength="120" value="'+esc(p.name)+'"></label><label>Email address<input value="'+esc(p.email)+'" readonly disabled></label><label>Phone number<input name="phone" maxlength="40" value="'+esc(p.phone)+'" placeholder="Add contact number"></label><label>Company / Organisation<input name="company" maxlength="160" value="'+esc(p.company)+'" placeholder="Stanley Tech Connect"></label><div class="stc-own-profile-actions"><button type="submit" class="stc-profile-primary-action">Save profile</button><button type="button" id="stcOwnProfileClose">Close</button></div><p id="stcOwnProfileStatus" class="stc-account-status" aria-live="polite"></p></form><section class="stc-own-avatar-upload"><div><strong>Profile photo</strong><p>JPG, PNG or WEBP image, maximum 2 MB.</p></div><label class="stc-own-avatar-picker">Choose image<input id="stcOwnAvatarFile" type="file" accept="image/jpeg,image/png,image/webp"></label><p id="stcOwnAvatarStatus" class="stc-account-status" aria-live="polite"></p></section>';
        $("#stcOwnProfileClose",modal)?.addEventListener("click",close);
        $("#stcOwnProfileDismiss",modal)?.addEventListener("click",close);
        $("#stcOwnProfileForm",modal)?.addEventListener("submit",async event=>{
          event.preventDefault();const form=event.currentTarget,button=form.querySelector('[type="submit"]'),status=$("#stcOwnProfileStatus",modal);button.disabled=true;status.textContent="Saving…";
          try {const data=Object.fromEntries(new FormData(form).entries());await request("/api/admin/me/profile",{method:"PATCH",body:JSON.stringify(data)});status.textContent="Your profile has been updated.";const title=$(".stc-own-profile-hero h3",modal);if(title)title.textContent=data.name;}
          catch(error){status.textContent=error.message;status.classList.add("is-error");}finally{button.disabled=false;}
        });
        $("#stcOwnAvatarFile",modal)?.addEventListener("change",event=>{
          const file=event.target.files?.[0];if(!file)return;const status=$("#stcOwnAvatarStatus",modal);status.textContent="Uploading photo…";
          if(file.size>2*1024*1024){status.textContent="Image must be no larger than 2 MB.";event.target.value="";return;}
          const reader=new FileReader();reader.onload=async()=>{try{const data=String(reader.result).split(",")[1];const saved=await request("/api/admin/me/avatar",{method:"POST",body:JSON.stringify({mimeType:file.type,data})});$("#stcOwnProfileAvatar",modal).innerHTML='<img src="'+esc(saved.image)+'" alt="Administrator profile photo">';status.textContent="Profile photo updated.";const mini=$("#stcAdminProfileButton .stc-admin-profile-mini");if(mini)mini.innerHTML='<img src="'+esc(saved.image)+'" alt="">';}catch(error){status.textContent=error.message;status.classList.add("is-error");}};
          reader.onerror=()=>{status.textContent="Could not read this image file.";};reader.readAsDataURL(file);
        });
      } catch(error){body.innerHTML='<p class="stc-account-status is-error">'+esc(error.message)+'</p>';}
    });
    modal.addEventListener("click",event=>{if(event.target===modal)close();});
    document.addEventListener("keydown",event=>{if(event.key==="Escape"&&!modal.classList.contains("hidden"))close();});
  }

  function renderAdminChart(card) {
    const entries=JSON.parse(card.dataset.chartValues||"[]"), type=card.querySelector("[data-chart-type]")?.value||"bar", suffix=card.dataset.chartSuffix||"";
    const host=card.querySelector(".stc-admin-chart-visual");
    if(!host)return;
    if(!entries.length){host.innerHTML='<p class="stc-dash-empty">No records available for this chart yet.</p>';return;}
    const max=Math.max(1,...entries.map(x=>x[1]));
    if(type==="donut"){
      const total=entries.reduce((sum,x)=>sum+x[1],0)||1;let cursor=0;
      const stops=entries.map((item,i)=>{const start=cursor;cursor+=item[1]/total*100;return adminChartPalette[i%adminChartPalette.length]+" "+start+"% "+cursor+"%"}).join(",");
      host.innerHTML='<div class="stc-admin-donut-layout"><div class="stc-admin-donut" style="background:conic-gradient('+stops+')"><div><strong>'+total.toLocaleString()+ '</strong><span>Total</span></div></div><ul class="stc-admin-chart-legend">'+entries.map((x,i)=>'<li><i style="background:'+adminChartPalette[i%adminChartPalette.length]+'"></i><span>'+esc(x[0].replaceAll("_"," "))+'</span><strong>'+esc(x[1].toLocaleString()+suffix)+'</strong></li>').join("")+'</ul></div>';
    } else if(type==="line"){
      const width=620,height=230,pad=30,step=entries.length>1?(width-pad*2)/(entries.length-1):0;
      const points=entries.map((x,i)=>[pad+i*step,height-pad-(x[1]/max)*(height-pad*2)]);
      const path=points.map((p,i)=>(i?"L":"M")+p[0].toFixed(1)+" "+p[1].toFixed(1)).join(" ");
      host.innerHTML='<div class="stc-admin-line-wrap"><svg viewBox="0 0 '+width+' '+height+'" role="img" aria-label="'+esc(card.querySelector("h3")?.textContent||"Trend")+' line chart"><line x1="'+pad+'" y1="'+(height-pad)+'" x2="'+(width-pad)+'" y2="'+(height-pad)+'" stroke="#e4edf3"/><path d="'+path+'" fill="none" stroke="#078eae" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>'+points.map((p,i)=>'<circle cx="'+p[0]+'" cy="'+p[1]+'" r="5" fill="#078eae"><title>'+esc(entries[i][0]+": "+entries[i][1])+'</title></circle>').join("")+'</svg><div class="stc-admin-line-labels">'+entries.map(x=>'<span>'+esc(x[0])+'</span>').join("")+'</div></div>';
    } else {
      host.innerHTML='<div class="stc-admin-bars">'+entries.map((x,i)=>'<div class="stc-admin-bar-row"><div><span>'+esc(x[0].replaceAll("_"," "))+'</span><strong>'+esc(x[1].toLocaleString()+suffix)+'</strong></div><div class="stc-admin-bar-track"><i style="width:'+Math.max(0,x[1]/max*100)+'%;background:'+adminChartPalette[i%adminChartPalette.length]+'"></i></div></div>').join("")+'</div>';
    }
  }
  function bindAdminDashboard() {
    const rootEl=root(), prefsKey="stcAdminDashboardPrefs";
    const read=()=>{try{return JSON.parse(localStorage.getItem(prefsKey)||"{}")}catch{return {}}};
    const save=p=>{try{localStorage.setItem(prefsKey,JSON.stringify(p))}catch{}};
    const grid=$("#stcAdminChartGrid",rootEl), toggle=$("#stcAdminCustomize",rootEl), controls=$("#stcAdminLayoutControls",rootEl);
    const navToggle=$("#stcAdminNavToggle",rootEl), sidebar=$("#stcAdminSidebar",rootEl);
    const period=$("#stcAdminChartPeriod",rootEl), monthly=grid?.querySelector('[data-chart-key="monthly"]');
    const fullMonthlyValues=monthly?.dataset.chartValues||"[]";
    period?.addEventListener("change",()=>{
      if(!monthly)return;
      const all=JSON.parse(fullMonthlyValues);
      const count=period.value==="all"?all.length:Number(period.value);
      monthly.dataset.chartValues=JSON.stringify(all.slice(-count));
      renderAdminChart(monthly);
    });
    navToggle?.addEventListener("click",()=>{const open=navToggle.getAttribute("aria-expanded")!=="true";navToggle.setAttribute("aria-expanded",String(open));sidebar?.classList.toggle("is-open",open);});
    sidebar?.querySelectorAll("a").forEach(link=>link.addEventListener("click",()=>{navToggle?.setAttribute("aria-expanded","false");sidebar.classList.remove("is-open");}));
    const prefs=read();
    if(grid){
      grid.classList.toggle("is-three-columns",prefs.columns===3);
      grid.classList.toggle("is-compact",prefs.compact===true);
      grid.querySelectorAll(".stc-admin-chart").forEach(card=>{
        const key=card.dataset.chartKey;
        card.hidden=Array.isArray(prefs.hidden)&&prefs.hidden.includes(key);
        const select=card.querySelector("[data-chart-type]");
        if(select&&prefs.types?.[key])select.value=prefs.types[key];
        renderAdminChart(card);
      });
      grid.addEventListener("change",event=>{
        const card=event.target.closest(".stc-admin-chart");if(!card)return;
        const p=read(),key=card.dataset.chartKey;
        if(event.target.matches("[data-chart-type]")){p.types={...(p.types||{}),[key]:event.target.value};save(p);renderAdminChart(card);}
        if(event.target.matches("[data-chart-visible]")){const hidden=new Set(p.hidden||[]);event.target.checked?hidden.delete(key):hidden.add(key);p.hidden=[...hidden];save(p);card.hidden=!event.target.checked;}
      });
    }
    if(toggle&&controls){
      toggle.addEventListener("click",()=>{const active=controls.hidden;controls.hidden=!active;toggle.setAttribute("aria-expanded",String(active));toggle.textContent=active?"Done customizing":"Customize dashboard";grid?.classList.toggle("is-customizing",active);});
      controls.querySelector("[data-layout-columns]")?.addEventListener("change",event=>{const p=read();p.columns=Number(event.target.value);save(p);grid?.classList.toggle("is-three-columns",p.columns===3);});
      controls.querySelector("[data-layout-compact]")?.addEventListener("change",event=>{const p=read();p.compact=event.target.checked;save(p);grid?.classList.toggle("is-compact",p.compact);});
      controls.querySelector("[data-layout-reset]")?.addEventListener("click",()=>{try{localStorage.removeItem(prefsKey)}catch{};if(grid){grid.classList.remove("is-three-columns","is-compact");grid.querySelectorAll(".stc-admin-chart").forEach(card=>{card.hidden=false;const select=card.querySelector("[data-chart-type]");select.value=card.dataset.chartKey==="monthly"? "line":card.dataset.chartKey==="project"||card.dataset.chartKey==="payment"||card.dataset.chartKey==="enrolment"||card.dataset.chartKey==="enquiry"?"donut":"bar";const visible=card.querySelector("[data-chart-visible]");if(visible)visible.checked=true;renderAdminChart(card);});}const compact=controls.querySelector("[data-layout-compact]");if(compact)compact.checked=false;const columns=controls.querySelector("[data-layout-columns]");if(columns)columns.value="2";});
    }
  }


  const adminEditableFields = {
    staff:["role","is_active"], profiles:["full_name","phone","company","account_type","institution","department","study_level","student_number"], clients:["full_name","phone","company"], students:["full_name","phone","institution","department","study_level","student_number"], enquiries:["name","email","phone","service","subject","message","status"],
    projects:["title","description","service","status","progress","start_date","due_date","priority","budget_amount","currency","project_manager","assigned_team","deliverables","internal_notes"],
    quotes:["title","description","scope_of_work","amount","subtotal","discount_amount","tax_rate","tax_amount","currency","payment_terms","terms_conditions","status","valid_until"],
    invoices:["description","amount","currency","status","due_date"],
    tickets:["status","priority"], services:["slug","name","summary","description","active","sort_order"],
    posts:["title","slug","excerpt","body","status","published_at"],
    portfolio:["title","slug","category","summary","details","url","featured"],
    media:["title","description","category","is_featured","is_published"],
    enrollments:["course_name","mode","institution","department","study_level","placement_duration","start_date","supervisor","status"],
    certificates:["certificate_title","programme","grade","description","status"], awards:["status"]
  };
  const resourceDropdownOptions = {
    account_type:[["student","Student / Trainee"],["client","Client"]],
    service:[["Web Development","Web Development"],["Graphic Design","Graphic Design"],["Computer Training","Computer Training"],["IT Consulting","IT Consulting"],["Student Project Support","Student Project Support"],["Computer Repairs","Computer Repairs"],["Data Analysis Training","Data Analysis Training"],["Virtual Assistant Training","Virtual Assistant Training"],["SIWES / IT Placement","SIWES / IT Placement"]],
    course_name:["Web Development","Graphic Design","UI/UX Design","Digital Marketing","Data Analysis","Computer Appreciation","Microsoft Office","CorelDRAW","Canva","Video Editing","Programming","Cybersecurity","Computer Networking","SIWES Industrial Training","SIWES Placement Programme","Other / Not listed"].map(x=>[x,x]),
    mode:[["onsite","On-site"],["online","Online"],["hybrid","Hybrid"]],
    department:["Computer Science","Information Technology","Software Engineering","Graphics & Multimedia","Business Administration","Public Administration","Accounting","Marketing","Electrical / Electronics","Other / Not listed"].map(x=>[x,x]),
    study_level:[["secondary","Secondary School"],["nd","ND"],["hnd","HND"],["nce","NCE"],["undergraduate","Undergraduate"],["graduate","Graduate"],["postgraduate","Postgraduate"],["other","Other / Not listed"]],
    placement_duration:[["1-2_weeks","1–2 weeks"],["1_month","1 month"],["2_months","2 months"],["3_months","3 months"],["6_months","6 months"],["12_months","12 months"],["other","Other / Not listed"]],
    priority:[["low","Low"],["normal","Normal"],["high","High"],["urgent","Urgent"]],
    currency:[["NGN","NGN – Nigerian Naira"],["USD","USD – US Dollar"],["GBP","GBP – Pound Sterling"],["EUR","EUR – Euro"]]
  };
  const resourceStatusOptions = {
    enrollments:[["pending","Pending"],["approved","Approved"],["in_progress","In Progress"],["completed","Completed"],["rejected","Rejected"],["withdrawn","Withdrawn"]],
    projects:[["draft","Draft"],["pending","Pending"],["in_progress","In Progress"],["on_hold","On Hold"],["review","In Review"],["completed","Completed"],["cancelled","Cancelled"]],
    quotes:[["draft","Draft"],["sent","Sent"],["accepted","Accepted"],["rejected","Rejected"],["expired","Expired"]],
    invoices:[["draft","Draft"],["pending","Pending"],["partially_paid","Partially Paid"],["overdue","Overdue"],["cancelled","Cancelled"]],
    tickets:[["open","Open"],["in_progress","In Progress"],["waiting","Waiting"],["resolved","Resolved"],["closed","Closed"]],
    enquiries:[["new","New"],["in_review","In Review"],["contacted","Contacted"],["qualified","Qualified"],["converted","Converted"],["closed","Closed"]],
    certificates:[["draft","Draft"],["issued","Issued"],["revoked","Revoked"]],
    awards:[["draft","Draft"],["issued","Issued"],["revoked","Revoked"]],
    posts:[["draft","Draft"],["published","Published"],["archived","Archived"]]
  };
  function resourceSelectField(key,value,required,resource) {
    let options=resourceDropdownOptions[key]||null;
    if(key==="status") options=resourceStatusOptions[resource]||[["pending","Pending"],["active","Active"],["inactive","Inactive"],["completed","Completed"],["cancelled","Cancelled"]];
    if(!options)return null;
    const current=value===undefined||value===null?"":String(value);
    const hasCurrent=options.some(([v])=>v===current);
    const choices=(current&&!hasCurrent?[[current,current.replaceAll("_"," ").replace(/^./,x=>x.toUpperCase())],...options]:options);
    return '<label class="stc-field">'+esc(key.replaceAll("_"," "))+'<select name="'+esc(key)+'" '+(required?'required':'')+'><option value="">Choose '+esc(key.replaceAll("_"," "))+'</option>'+choices.map(([v,label])=>'<option value="'+esc(v)+'" '+(v===current?'selected':'')+'>'+esc(label)+'</option>').join("")+'</select></label>';
  }
  function resourceEditorField(key,value,resource) {
    const label=esc(key.replaceAll("_"," "));
    const dropdown=resourceSelectField(key,value,false,resource);if(dropdown)return dropdown;
    if(key==="role") return '<label class="stc-field">'+label+'<select name="role">'+staffRoleDefinitions.map(r=>'<option value="'+esc(r.role_key)+'" '+(value===r.role_key?"selected":"")+ '>'+esc(r.label)+'</option>').join("")+'</select></label>';
    if(typeof value==="boolean") return '<label class="stc-field stc-admin-edit-check"><input type="checkbox" name="'+esc(key)+'" '+(value?'checked':'')+'> '+label+'</label>';
    const long=["description","summary","excerpt","body","details","deliverables","internal_notes","scope_of_work","payment_terms","terms_conditions"].includes(key);
    const type=["amount","progress","sort_order","budget_amount","subtotal","discount_amount","tax_rate","tax_amount"].includes(key)?"number":["start_date","due_date","valid_until"].includes(key)?"date":"text";
    const displayValue=key==="published_at"&&value?String(value).slice(0,10):(value??"");const rows=key==="body"||key==="details"?10:key==="excerpt"||key==="summary"?4:3;const input=long?'<textarea name="'+esc(key)+'" rows="'+rows+'">'+esc(displayValue)+'</textarea>':'<input name="'+esc(key)+'" type="'+type+'" value="'+esc(displayValue)+'" '+(type==="number"?'step="any"':'')+'>';
    return '<label class="stc-field">'+label+input+'</label>';
  }
  function bindAdminResource(items,resource) {
    const rootEl=root(), fields=adminEditableFields[resource]||[];
    const search=$("#stcResourceSearch",rootEl), body=$("#stcResourceRows",rootEl), pageLabel=$("#stcResourcePage",rootEl);
    const roleFilter=$("#stcStaffRoleFilter",rootEl), statusFilter=$("#stcStaffStatusFilter",rootEl), serviceStatusFilter=$("#stcServiceStatusFilter",rootEl), postsStatusFilter=$("#stcPostsStatusFilter",rootEl), portfolioFeatureFilter=$("#stcPortfolioFeatureFilter",rootEl), paymentStatusFilter=$("#stcPaymentStatusFilter",rootEl), paymentMethodFilter=$("#stcPaymentMethodFilter",rootEl), profileTypeFilter=$("#stcProfileTypeFilter",rootEl), profileCompletionFilter=$("#stcProfileCompletionFilter",rootEl), profileStatusFilter=$("#stcProfileStatusFilter",rootEl), studentInstitutionFilter=$("#stcStudentInstitutionFilter",rootEl), studentDepartmentFilter=$("#stcStudentDepartmentFilter",rootEl), studentLevelFilter=$("#stcStudentLevelFilter",rootEl);
    const pageSize=10; let page=0, filtered=items.slice();
    const applyFilters=()=>{
      const q=(search?.value||"").trim().toLowerCase(), role=roleFilter?.value||"", status=statusFilter?.value||"", profileType=profileTypeFilter?.value||"", profileCompletion=profileCompletionFilter?.value||"";
      filtered=items.filter(item=>{
        const matchesSearch=!q||Object.values(item).some(v=>String(v??"").toLowerCase().includes(q));
        const matchesRole=!role||item.role===role;
        const matchesStatus=!status||(status==="active"?item.is_active===true:item.is_active===false);
        const matchesServiceStatus=!serviceStatusFilter?.value||(serviceStatusFilter.value==="active"?item.active===true:item.active===false);
        const matchesPostsStatus=!postsStatusFilter?.value||item.status===postsStatusFilter.value;
        const matchesPortfolioFeature=!portfolioFeatureFilter?.value||(portfolioFeatureFilter.value==="featured"?item.featured===true:item.featured===false);
        const matchesPaymentStatus=!paymentStatusFilter?.value||item.status===paymentStatusFilter.value;
        const matchesPaymentMethod=!paymentMethodFilter?.value||item.method===paymentMethodFilter.value;
        const matchesProfileType=!profileType||(profileType==="admin"?Boolean(item.staff_role||item.email?.toLowerCase()==="stanleytechconnect@gmail.com"):item.account_type===profileType);
        const matchesProfileCompletion=!profileCompletion||(profileCompletion==="complete"?item.profile_complete===true:item.profile_complete===false);
        const matchesProfileStatus=!profileStatusFilter?.value||item.account_status===profileStatusFilter.value;
        const matchesInstitution=!studentInstitutionFilter?.value||item.institution===studentInstitutionFilter.value;
        const matchesDepartment=!studentDepartmentFilter?.value||item.department===studentDepartmentFilter.value;
        const matchesLevel=!studentLevelFilter?.value||item.study_level===studentLevelFilter.value;
        return matchesSearch&&matchesRole&&matchesStatus&&matchesServiceStatus&&matchesPostsStatus&&matchesPortfolioFeature&&matchesPaymentStatus&&matchesPaymentMethod&&matchesProfileType&&matchesProfileCompletion&&matchesProfileStatus&&matchesInstitution&&matchesDepartment&&matchesLevel;
      });
      page=0;renderRows();
    };
    const keys=resource==="certificates"?["certificate_number","recipient_name","recipient_email","recipient_organisation","certificate_title","programme","certificate_type","payment_amount","payment_currency","payment_status","status","issued_at"]:resource==="enquiries"?["name","email","phone","service","subject","status","created_at"]:resource==="clients"?["full_name","email","company","phone","project_count","invoice_count"]:resource==="staff"?["full_name","phone","department","role","is_active","user_id"]:resource==="profiles"?["full_name","email","account_type","phone","institution","department","student_number","account_status"]:resource==="students"?["full_name","email","student_number","institution","department","study_level","training_count"]:resource==="enrollments"?["student_name","email","course_name","mode","start_date","status","created_at"]:resource==="projects"?["project_reference","title","client_name","service","status","progress","priority","due_date"]:resource==="quotes"?["reference","title","client_name","amount","currency","status","valid_until","enquiry_subject"]:resource==="invoices"?["reference","client_name","description","amount","currency","total_paid","balance_due","status","due_date"]:resource==="payments"?["reference","client_name","invoice_reference","amount","currency","method","status","created_at"]:resource==="services"?["name","slug","summary","active","sort_order"]:resource==="posts"?["title","slug","excerpt","status","published_at"]:resource==="portfolio"?["title","slug","category","summary","featured","url"]:resource==="media"?["title","category","media_type","is_featured","is_published","created_at","preview"]:Object.keys(items[0]||{}).filter(k=>!["raw","content"].includes(k));
    const renderRows=()=>{
      const start=page*pageSize, visible=filtered.slice(start,start+pageSize);
      body.innerHTML=visible.length?visible.map(item=>{
        const cells=keys.slice(0,resource==="profiles"?8:7).map(key=>{let value=item[key];if(resource==="payments"&&key==="status")value=String(value||"").replaceAll("_"," ").replace(/^./,x=>x.toUpperCase());if(resource==="payments"&&key==="method")value=String(value||"").replaceAll("_"," ").replace(/^./,x=>x.toUpperCase());if(resource==="payments"&&key==="created_at")value=value?new Date(value).toLocaleString():"—";if(resource==="services"&&key==="active")value=value?"Published":"Hidden";if(resource==="posts"&&key==="status")value=({draft:"Draft",published:"Published",archived:"Archived"})[value]||value;if(resource==="posts"&&key==="published_at")value=value?new Date(value).toLocaleString():"Not published";if(resource==="portfolio"&&key==="featured")value=value?"Featured":"Standard";if(resource==="media"&&key==="is_featured")value=value?"Featured":"Standard";if(resource==="media"&&key==="is_published")value=value?"Published":"Hidden";if(resource==="media"&&key==="created_at")value=value?new Date(value).toLocaleDateString():"—";if(resource==="enrollments"&&["created_at","start_date"].includes(key))value=value?new Date(value+(key==="start_date"?"T00:00:00":"")).toLocaleDateString():"—";if(resource==="enrollments"&&key==="status")value=String(value||"pending").replaceAll("_"," ");if(resource==="profiles"&&["phone","institution","department","student_number"].includes(key))value=(value===null||value===undefined||String(value).trim()===""||["null","undefined"].includes(String(value).trim().toLowerCase()))?"Not provided":value;if(resource==="profiles"&&key==="full_name")value=value||item.email||"Unnamed account";if(resource==="profiles"&&key==="account_type")value=item.staff_role?(item.staff_role==="super_admin"?"Super Admin":(roleNames[item.staff_role]||"Administrator")):(item.email?.toLowerCase()==="stanleytechconnect@gmail.com"?"Super Admin":({student:"Student",client:"Client",unclassified:"Unclassified"})[value]||"Unclassified");if(resource==="profiles"&&key==="has_profile")value=value?"Profile exists":"No profile";if(resource==="profiles"&&key==="profile_complete")value=value?"Complete":"Incomplete";if(resource==="profiles"&&key==="email_verified")value=value?"Verified":"Unverified";if(resource==="profiles"&&key==="staff_role")value=value||"—";if(resource==="profiles"&&key==="created_at")value=value?new Date(value).toLocaleDateString():"—";if(resource==="profiles"&&key==="account_status")value=({active:"Active",suspended:"Suspended",locked:"Locked",record_only:"Record only · no login"})[value]||"Active";const cell=resource==="media"&&key==="preview"&&item.url?'<a class="stc-media-thumb-link" href="'+esc(item.url)+'" target="_blank" rel="noopener"><img class="stc-media-thumb" src="'+esc(item.url)+'" alt="'+esc(item.title||"STC media")+'" loading="lazy"></a>':esc(typeof value==="object"?JSON.stringify(value):value??"—");return '<td>'+cell+'</td>';}).join("");
        const id=item.id??item.user_id??"";
        return '<tr>'+cells+'<td>'+(resource==="certificates"?'<div class="stc-staff-row-actions">'+(item.payment_receipt_url?'<a class="stc-admin-edit-button" href="'+esc(item.payment_receipt_url)+'" target="_blank" rel="noopener">Payment receipt</a>':'')+(item.certificate_file_url?'<a class="stc-admin-edit-button" href="'+esc(item.certificate_file_url)+'" target="_blank" rel="noopener">View file</a>':(item.certificate_type==="external"&&item.status!=="issued"?'<span class="stc-account-status">Awaiting payment</span>':'<button type="button" class="stc-admin-edit-button" data-external-print="'+esc(id)+'">Preview / Print</button>'))+(item.certificate_type==="external"&&item.payment_status!=="paid"?'<button type="button" class="stc-admin-edit-button" data-external-confirm="'+esc(id)+'">Confirm payment & issue</button>':'')+'<button type="button" class="stc-staff-remove-button" data-resource-delete-id="'+esc(id)+'">Delete</button></div>':resource==="enrollments"?'<div class="stc-staff-row-actions"><button type="button" class="stc-admin-edit-button" data-edit-id="'+esc(id)+'">Edit</button><button type="button" class="stc-staff-remove-button" data-resource-delete-id="'+esc(id)+'">Delete</button></div>':resource==="students"?'<div class="stc-staff-row-actions"><button type="button" class="stc-admin-edit-button" data-student-view-id="'+esc(id)+'">View</button><button type="button" class="stc-admin-edit-button" data-edit-id="'+esc(id)+'">Edit</button>'+(item.login_status==="Record only"?'<button type="button" class="stc-admin-edit-button" data-link-record-id="'+esc(id)+'">Link login</button>':'')+'<button type="button" class="stc-staff-remove-button" data-student-delete-id="'+esc(id)+'">Delete</button></div>':resource==="profiles"?'<div class="stc-staff-row-actions"><button type="button" class="stc-admin-edit-button" data-profile-view-id="'+esc(id)+'">View</button>'+(item.has_profile?'<button type="button" class="stc-admin-edit-button" data-edit-id="'+esc(id)+'">Edit</button><button type="button" class="stc-staff-remove-button" data-profile-delete-id="'+esc(id)+'">Delete profile</button>':'<span class="stc-account-status">Details incomplete</span>')+(item.account_status==="record_only"?'<button type="button" class="stc-admin-edit-button" data-link-record-id="'+esc(id)+'">Link login</button>':'<button type="button" class="stc-admin-edit-button" data-account-status="'+(item.account_status==="active"?"suspended":"active")+'" data-account-id="'+esc(id)+'">'+(item.account_status==="active"?"Suspend":item.account_status==="locked"?"Unlock":"Activate")+'</button><button type="button" class="stc-staff-remove-button" data-account-status="locked" data-account-id="'+esc(id)+'" '+(item.account_status==="locked"?"disabled":"")+'>'+(item.account_status==="locked"?"Locked":"Lock")+'</button>')+'</div>':(fields.length||resource==="payments")&&id?'<div class="stc-staff-row-actions">'+(resource==="tickets"?'<button type="button" class="stc-admin-edit-button" data-ticket-view-id="'+esc(id)+'">Open ticket</button>':"")+(resource==="enquiries"?'<button type="button" class="stc-admin-edit-button" data-enquiry-view-id="'+esc(id)+'">View message</button>':"")+(resource==="quotes"?'<button type="button" class="stc-admin-edit-button" data-quote-print-id="'+esc(id)+'">Preview / Print</button><button type="button" class="stc-admin-edit-button" data-quote-invoice-id="'+esc(id)+'">Create invoice</button>':resource==="invoices"?'<button type="button" class="stc-admin-edit-button" data-invoice-print-id="'+esc(id)+'">Preview / Print</button>':resource==="payments"?('<button type="button" class="stc-admin-edit-button" data-payment-detail-id="'+esc(id)+'">Details</button>')+(item.has_receipt?'<button type="button" class="stc-admin-edit-button" data-payment-receipt-id="'+esc(id)+'">View receipt</button>':'')+(item.status==="pending_verification"?'<button type="button" class="stc-admin-edit-button" data-payment-approve-id="'+esc(id)+'">Approve</button><button type="button" class="stc-staff-remove-button" data-payment-reject-id="'+esc(id)+'">Reject</button>':''):'')+(resource==="payments"?"":'<button type="button" class="stc-admin-edit-button" data-edit-id="'+esc(id)+'">Edit</button>')+(["enquiries","quotes","invoices","services","posts","portfolio","media"].includes(resource)?'<button type="button" class="stc-staff-remove-button" data-resource-delete-id="'+esc(id)+'">Delete</button>':"")+(resource==="staff"?'<button type="button" class="stc-staff-remove-button" data-remove-id="'+esc(id)+'">Remove access</button>':resource==="clients"?'<button type="button" class="stc-admin-edit-button" data-client-view-id="'+esc(id)+'">View details</button>'+(item.login_status==="Record only"?'<button type="button" class="stc-admin-edit-button" data-link-record-id="'+esc(id)+'">Link login</button>':'')+'<button type="button" class="stc-staff-remove-button" data-client-delete-id="'+esc(id)+'">Delete client</button>':'')+'</div>':'—')+'</td></tr>';
      }).join(""):'<tr><td colspan="'+(Math.min(keys.length,7)+1)+'" class="stc-dash-empty">No matching records.</td></tr>';
      pageLabel.textContent=filtered.length?("Showing "+(start+1)+"–"+Math.min(start+pageSize,filtered.length)+" of "+filtered.length):"0 records";
      $("#stcResourcePrev",rootEl).disabled=page===0;
      $("#stcResourceNext",rootEl).disabled=(page+1)*pageSize>=filtered.length;
    };
    search?.addEventListener("input",applyFilters);
    roleFilter?.addEventListener("change",applyFilters);
    statusFilter?.addEventListener("change",applyFilters);
    serviceStatusFilter?.addEventListener("change",applyFilters);
    postsStatusFilter?.addEventListener("change",applyFilters);
    portfolioFeatureFilter?.addEventListener("change",applyFilters);
    paymentStatusFilter?.addEventListener("change",applyFilters);paymentMethodFilter?.addEventListener("change",applyFilters);
    profileTypeFilter?.addEventListener("change",applyFilters);
    profileCompletionFilter?.addEventListener("change",applyFilters);profileStatusFilter?.addEventListener("change",applyFilters);
    studentInstitutionFilter?.addEventListener("change",applyFilters);studentDepartmentFilter?.addEventListener("change",applyFilters);studentLevelFilter?.addEventListener("change",applyFilters);
    $("#stcResourcePrev",rootEl)?.addEventListener("click",()=>{page=Math.max(0,page-1);renderRows();});
    $("#stcResourceNext",rootEl)?.addEventListener("click",()=>{if((page+1)*pageSize<filtered.length)page++;renderRows();});
    body?.addEventListener("click", async event => {
      const linkRecord=event.target.closest("[data-link-record-id]");
      if(linkRecord){
        const recordId=linkRecord.dataset.linkRecordId;
        const linkModal=document.createElement("div");linkModal.className="stc-admin-edit-modal";
        linkModal.innerHTML='<div class="stc-admin-edit-card"><div class="stc-admin-panel-heading"><h3>Link an STC login account</h3><button type="button" id="stcLinkClose">×</button></div><label class="stc-field">Existing STC login account<select id="stcLinkAccount"><option value="">Loading eligible accounts…</option></select></label><div class="stc-admin-edit-actions"><button type="button" id="stcLinkCancel" class="stc-admin-edit-cancel">Cancel</button><button type="button" id="stcLinkSubmit" class="stc-auth-submit">Link account</button></div></div>';
        root().appendChild(linkModal);const close=()=>linkModal.remove();linkModal.querySelector("#stcLinkClose").onclick=close;linkModal.querySelector("#stcLinkCancel").onclick=close;
        const select=linkModal.querySelector("#stcLinkAccount");
        try{const endpoint=resource==="students"?"students":resource==="clients"?"clients":"profiles";const data=await request("/api/admin/"+endpoint+"/accounts");const accounts=data.accounts||[];select.innerHTML='<option value="">Choose an existing STC account</option>'+accounts.map(x=>'<option value="'+esc(x.user_id)+'">'+esc(x.name||x.full_name||x.email||"Account")+' — '+esc(x.email||"")+'</option>').join("");if(!accounts.length)select.innerHTML='<option value="">No eligible accounts available</option>';}catch(error){select.innerHTML='<option value="">Could not load accounts</option>';window.alert(error.message);}
        linkModal.querySelector("#stcLinkSubmit").onclick=async()=>{if(!select.value){window.alert("Choose an account first.");return;}try{await request("/api/admin/people/"+encodeURIComponent(recordId)+"/link",{method:"POST",body:JSON.stringify({resource,user_id:select.value})});close();await renderDashboard();}catch(error){window.alert(error.message);}};
        return;
      }
      const clientView=event.target.closest("[data-client-view-id]");
      if(clientView&&resource==="clients"){
        const id=clientView.dataset.clientViewId;
        try{
          const data=await request("/api/admin/clients/"+encodeURIComponent(id)+"/details");
          const c=data.client;
          const modal=document.createElement("div");
          modal.className="stc-admin-edit-modal";
          modal.innerHTML='<div class="stc-admin-edit-card stc-client-detail-card"><div class="stc-admin-panel-heading"><div><h3>'+esc(c.full_name||"Client")+'</h3><p>'+esc(c.email||"")+' · '+esc(c.company||"Individual client")+'</p></div><button type="button" id="stcClientDetailClose">×</button></div><div class="stc-profile-summary">'+metric("Projects",data.projects.length)+metric("Invoices",data.invoices.length)+metric("Support tickets",data.tickets.length)+metric("Account status",c.account_status)+'</div><h4>Client information</h4><p>Phone: '+esc(c.phone||"Not provided")+' · Registered: '+esc(c.registered_at?new Date(c.registered_at).toLocaleDateString():"—")+'</p><div class="stc-client-detail-grid"><section><h4>Communication centre</h4><form id="stcClientInteractionForm"><label>Type<select name="interaction_type"><option value="note">Internal note</option><option value="email">Email</option><option value="call">Call</option><option value="meeting">Meeting</option><option value="message">Message</option></select></label><label>Subject<input name="subject" required maxlength="160"></label><label>Details<textarea name="body" required maxlength="5000"></textarea></label><button class="stc-auth-submit">Save communication</button></form><div>'+data.communications.map(x=>'<p><b>'+esc(x.subject)+'</b><br>'+esc(x.body)+'</p>').join("")+'</div></section><section><h4>Client documents</h4><form id="stcClientDocumentForm"><label>Title<input name="title" required maxlength="160"></label><label>Secure file URL<input name="document_url" type="url" required placeholder="https://…"></label><label>Type<input name="document_type"></label><label>Notes<textarea name="notes"></textarea></label><button class="stc-admin-edit-button">Add document link</button></form><div>'+data.documents.map(x=>'<p><a href="'+esc(x.document_url)+'" target="_blank" rel="noopener">'+esc(x.title)+'</a></p>').join("")+'</div></section></div><h4>Projects</h4><div class="stc-table-wrap"><table><tbody>'+data.projects.map(x=>'<tr><td>'+esc(x.title)+'</td><td>'+esc(x.status)+'</td><td>'+esc(x.progress)+'%</td></tr>').join("")+'</tbody></table></div><h4>Invoices</h4><div class="stc-table-wrap"><table><tbody>'+data.invoices.map(x=>'<tr><td>'+esc(x.reference)+'</td><td>'+esc(x.amount)+' '+esc(x.currency)+'</td><td>'+esc(x.status)+'</td></tr>').join("")+'</tbody></table></div><h4>Support tickets</h4><div class="stc-table-wrap"><table><tbody>'+data.tickets.map(x=>'<tr><td>'+esc(x.subject)+'</td><td>'+esc(x.status)+'</td><td>'+esc(x.priority)+'</td></tr>').join("")+'</tbody></table></div><h4>Activity timeline</h4><div>'+data.activity.map(x=>'<p>'+esc(x.action)+' · '+esc(x.created_at?new Date(x.created_at).toLocaleString():"")+'</p>').join("")+'</div></div>';
          root().appendChild(modal);
          modal.querySelector("#stcClientDetailClose").onclick=()=>modal.remove();
          modal.querySelector("#stcClientInteractionForm").onsubmit=async e=>{e.preventDefault();const f=e.currentTarget,p=Object.fromEntries(new FormData(f));try{await request("/api/admin/clients/"+encodeURIComponent(id)+"/interactions",{method:"POST",body:JSON.stringify(p)});modal.remove();clientView.click();}catch(err){window.alert(err.message);}};
          modal.querySelector("#stcClientDocumentForm").onsubmit=async e=>{e.preventDefault();const f=e.currentTarget,p=Object.fromEntries(new FormData(f));try{await request("/api/admin/clients/"+encodeURIComponent(id)+"/documents",{method:"POST",body:JSON.stringify(p)});modal.remove();clientView.click();}catch(err){window.alert(err.message);}};
        }catch(error){window.alert(error.message);}
        return;
      }
      const clientDelete=event.target.closest("[data-client-delete-id]");
      if(clientDelete&&resource==="clients"){
        const userId=clientDelete.dataset.clientDeleteId,record=items.find(item=>String(item.user_id)===userId);
        if(!window.confirm("Delete the client profile for "+(record?.full_name||record?.email||"this client")+"? The login account will remain. Linked projects or invoices prevent deletion."))return;
        clientDelete.disabled=true;
        try{await request("/api/admin/clients/"+encodeURIComponent(userId),{method:"DELETE"});await renderDashboard();}
        catch(error){window.alert(error.message);clientDelete.disabled=false;}return;
      }
      const studentDelete=event.target.closest("[data-student-delete-id]");
      if(studentDelete&&resource==="students"){
        const userId=studentDelete.dataset.studentDeleteId,record=items.find(item=>String(item.user_id)===userId);
        if(!window.confirm("Remove the student record for "+(record?.full_name||"this student")+"? The STC login account will remain active."))return;
        studentDelete.disabled=true;try{await request("/api/admin/students/"+encodeURIComponent(userId),{method:"DELETE"});await renderDashboard();}catch(error){window.alert(error.message);studentDelete.disabled=false;}return;
      }
      const accountStatusButton=event.target.closest("[data-account-status][data-account-id]");
      if(accountStatusButton&&resource==="profiles"){
        const userId=accountStatusButton.dataset.accountId,record=items.find(item=>String(item.user_id)===userId);
        if(userId===record?.user_id&&record?.email?.toLowerCase()==="stanleytechconnect@gmail.com"){window.alert("The primary Super Admin account is protected.");return;}
        const nextStatus=accountStatusButton.dataset.accountStatus;
        const reason=window.prompt("Optional reason for this account status change:","")||"";
        accountStatusButton.disabled=true;
        try{await request("/api/admin/profiles/"+encodeURIComponent(userId)+"/status",{method:"POST",body:JSON.stringify({status:nextStatus,reason})});await renderDashboard();}
        catch(error){window.alert(error.message);accountStatusButton.disabled=false;}
        return;
      }
      const profileDelete=event.target.closest("[data-profile-delete-id]");
      if(profileDelete&&resource==="profiles"){
        const userId=profileDelete.dataset.profileDeleteId,record=items.find(item=>String(item.user_id)===userId);
        if(!window.confirm("Delete the profile for "+(record?.full_name||record?.email||"this account")+"? This removes only the profile record. The login account and authentication data will remain."))return;
        profileDelete.disabled=true;
        try{await request("/api/admin/profiles/"+encodeURIComponent(userId),{method:"DELETE"});await renderDashboard();}
        catch(error){window.alert(error.message);profileDelete.disabled=false;}
        return;
      }
      const deleteEnrollment=event.target.closest("[data-resource-delete-id]");if(deleteEnrollment&&["enquiries","enrollments","certificates","quotes","invoices","services","posts","portfolio","media"].includes(resource)){const prompt=resource==="certificates"?"Permanently delete this certificate record? This action cannot be undone.":resource==="enquiries"?"Delete this enquiry permanently? This action cannot be undone.":resource==="quotes"?"Delete this quote permanently? This action cannot be undone.":resource==="invoices"?"Delete this invoice permanently? Payment records may remain for audit.":resource==="services"?"Delete this service from the STC website?":resource==="posts"?"Permanently delete this post or announcement?":resource==="portfolio"?"Delete this portfolio project?":resource==="media"?"Delete this media record and its stored image file permanently?":"Delete this training enrolment? The student account will remain.";if(!window.confirm(prompt))return;deleteEnrollment.disabled=true;try{await request("/api/admin/"+encodeURIComponent(resource)+"/"+encodeURIComponent(deleteEnrollment.dataset.resourceDeleteId),{method:"DELETE"});await renderDashboard();}catch(error){window.alert(error.message);deleteEnrollment.disabled=false;}return;}
      const removeButton = event.target.closest("[data-remove-id]");
      if (!removeButton || resource !== "staff") return;
      const userId = removeButton.dataset.removeId;
      const staff = items.find(item => String(item.user_id) === userId);
      const displayName = staff?.full_name || "this staff member";
      if (!window.confirm("Remove staff access for " + displayName + "? Their STC account and profile will remain; only their staff role will be removed.")) return;
      removeButton.disabled = true;
      try {
        await request("/api/admin/staff/" + encodeURIComponent(userId), { method: "DELETE" });
        await renderDashboard();
      } catch (error) {
        window.alert(error.message);
        removeButton.disabled = false;
      }
    });
    body?.addEventListener("click",async event=>{
      const convertButton=event.target.closest("[data-quote-invoice-id]");if(convertButton){const quote=items.find(item=>String(item.id)===convertButton.dataset.quoteInvoiceId);if(!quote)return;if(!window.confirm("Create an invoice from "+(quote.reference||"this quote")+"?"))return;convertButton.disabled=true;try{await request("/api/admin/quotes/"+encodeURIComponent(quote.id)+"/convert-to-invoice",{method:"POST",body:JSON.stringify({})});await renderDashboard();}catch(error){window.alert(error.message);}finally{convertButton.disabled=false;}return;}
       const invoicePrint=event.target.closest("[data-invoice-print-id]");if(invoicePrint&&resource==="invoices"){const invoice=items.find(item=>String(item.id)===invoicePrint.dataset.invoicePrintId);if(!invoice)return;const win=window.open("","_blank","width=900,height=720");if(!win){window.alert("Allow pop-ups to preview this invoice.");return;}const cash=value=>new Intl.NumberFormat("en-NG",{style:"currency",currency:invoice.currency||"NGN",maximumFractionDigits:2}).format(Number(value)||0);win.document.write('<!doctype html><html><head><meta charset="utf-8"><title>'+esc(invoice.reference||"STC Invoice")+'</title><style>body{font:15px Arial;color:#182235;padding:42px}header{display:flex;justify-content:space-between;border-bottom:3px solid #0b5bd3;padding-bottom:20px}h1{color:#0b5bd3}.panel{background:#f4f7fb;padding:16px;margin:22px 0}.total{text-align:right;font-size:24px;font-weight:bold;color:#0b5bd3}.print{position:fixed;right:20px;top:20px;padding:12px;background:#0b5bd3;color:white;border:0}@media print{.print{display:none}}</style></head><body><button class="print" onclick="window.print()">Print / Save as PDF</button><header><div><h1>STANLEY TECH CONNECT</h1><small>Connecting You to the Future of Technology</small></div><div><h2>INVOICE</h2><b>'+esc(invoice.reference||"")+'</b></div></header><div class="panel"><b>Bill to</b><h3>'+esc(invoice.client_name||"STC Client")+'</h3>'+esc(invoice.client_email||"")+'<p>Invoice date: '+esc(invoice.created_at?new Date(invoice.created_at).toLocaleDateString():"—")+'<br>Due date: '+esc(invoice.due_date||"—")+'</p></div><h2>Invoice details</h2><p style="white-space:pre-wrap">'+esc(invoice.description||"")+'</p><div class="total">Total: '+cash(invoice.amount)+'</div><div class="panel">Received: '+cash(invoice.total_paid||0)+'<br>Balance due: '+cash(invoice.balance_due??invoice.amount)+'</div><p>Thank you for choosing Stanley Tech Connect.</p></body></html>');win.document.close();return;}
       const printButton=event.target.closest("[data-quote-print-id]");
      if(printButton&&resource==="quotes"){
        const quote=items.find(item=>String(item.id)===printButton.dataset.quotePrintId);
        if(!quote)return;
        const printWindow=window.open("","_blank","width=900,height=900");
        if(!printWindow){window.alert("Please allow pop-ups to preview and print this quote.");return;}
        const money=value=>new Intl.NumberFormat("en-NG",{style:"currency",currency:quote.currency||"NGN",maximumFractionDigits:2}).format(Number(value)||0);
        printWindow.document.write('<!doctype html><html><head><meta charset="utf-8"><title>'+esc(quote.reference||"STC Quote")+'</title><style>body{font:15px Arial,sans-serif;color:#182235;margin:0;padding:42px}header{display:flex;justify-content:space-between;align-items:center;border-bottom:3px solid #0b5bd3;padding-bottom:22px}h1{font-size:30px;margin:0;color:#0b5bd3}small{color:#65748b}.meta{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin:28px 0}.panel{background:#f4f7fb;padding:16px;border-radius:10px}.scope{white-space:pre-wrap;line-height:1.6}.total{font-size:24px;font-weight:bold;text-align:right;margin:22px 0;color:#0b5bd3}.terms{margin-top:32px;border-top:1px solid #dbe2eb;padding-top:18px;white-space:pre-wrap}.print{position:fixed;right:24px;top:20px;background:#0b5bd3;color:#fff;border:0;padding:12px 18px;border-radius:8px;cursor:pointer}@media print{.print{display:none}body{padding:18mm}}</style></head><body><button class="print" onclick="window.print()">Print / Save as PDF</button><header><div><h1>STANLEY TECH CONNECT</h1><small>Connecting You to the Future of Technology</small></div><div style="text-align:right"><h2>QUOTATION</h2><b>'+esc(quote.reference||"")+'</b><br><small>Status: '+esc(quote.status||"draft")+'</small></div></header><div class="meta"><div class="panel"><small>PREPARED FOR</small><h3>'+esc(quote.client_name||"STC Client")+'</h3><div>'+esc(quote.client_email||"")+'</div></div><div class="panel"><small>QUOTE DETAILS</small><div>Issued: '+esc(quote.created_at?new Date(quote.created_at).toLocaleDateString():"—")+'</div><div>Valid until: '+esc(quote.valid_until||"—")+'</div><div>Related enquiry: '+esc(quote.enquiry_subject||"—")+'</div></div></div><h2>'+esc(quote.title||"")+'</h2><p>'+esc(quote.description||"")+'</p><h3>Scope of work</h3><div class="scope">'+esc(quote.scope_of_work||"")+'</div><div class="meta"><div class="panel">Subtotal: <b>'+money(quote.subtotal??quote.amount)+'</b><br>Discount: <b>'+money(quote.discount_amount)+'</b><br>Tax ('+esc(quote.tax_rate||0)+'%): <b>'+money(quote.tax_amount)+'</b></div><div class="total">Total: '+money(quote.amount)+'</div></div><div class="terms"><b>Payment terms</b><br>'+esc(quote.payment_terms||"To be agreed")+'<br><br><b>Terms & conditions</b><br>'+esc(quote.terms_conditions||"")+'</div><p style="margin-top:45px">Thank you for considering Stanley Tech Connect.</p></body></html>');
        printWindow.document.close();return;
      }
      const button=event.target.closest("[data-edit-id]");
      if(!button)return;
      const record=items.find(item=>String(item.id??item.user_id)===button.dataset.editId);
      if(!record)return;
      const editFields=fields.map(key=>resourceEditorField(key,record[key],resource)).join("");
      const modal=$("#stcAdminEditModal",rootEl);
      modal.innerHTML='<div class="stc-admin-edit-card"><div class="stc-admin-panel-heading"><h3>Edit '+esc(resourceNames[resource]||resource)+'</h3><button type="button" id="stcAdminEditClose" aria-label="Close">×</button></div><form id="stcAdminEditForm">'+editFields+'<div class="stc-admin-edit-actions"><button type="button" class="stc-admin-edit-cancel" id="stcAdminEditCancel">Cancel</button><button type="submit" class="stc-auth-submit">Save changes</button></div><p id="stcAdminEditStatus" class="stc-account-status" aria-live="polite"></p></form></div>';
      modal.classList.remove("hidden");
      const close=()=>modal.classList.add("hidden");
      $("#stcAdminEditClose",modal).onclick=close;$("#stcAdminEditCancel",modal).onclick=close;
      $("#stcAdminEditForm",modal).addEventListener("submit",async e=>{
        e.preventDefault();
        const form=e.currentTarget, submit=$('button[type="submit"]',form);
        submit.disabled=true;submit.textContent="Saving…";
        const payload={};
        for(const key of fields){
          const input=form.elements.namedItem(key); if(!input)continue;
          if(input.type==="checkbox")payload[key]=input.checked;
          else if(input.type==="number")payload[key]=input.value===""?null:Number(input.value);
          else payload[key]=input.value.trim();
        }
        try{
          await request("/api/admin/"+encodeURIComponent(resource)+"/"+encodeURIComponent(button.dataset.editId),{method:"PATCH",body:JSON.stringify(payload)});
          modal.classList.add("hidden");await renderDashboard();
        }catch(error){const status=$("#stcAdminEditStatus",modal);status.textContent=error.message;status.classList.add("is-error");}
        finally{submit.disabled=false;submit.textContent="Save changes";}
      });
    });
    body?.addEventListener("click",event=>{
      const enquiryView=event.target.closest("[data-enquiry-view-id]");
      if(enquiryView&&resource==="enquiries"){
        const record=items.find(item=>String(item.id)===enquiryView.dataset.enquiryViewId);if(!record)return;
        const modal=$("#stcProfileViewModal",rootEl);
        const details=[["Reference",record.id],["Name",record.name],["Email",record.email],["Phone",record.phone],["Service",record.service],["Subject",record.subject],["Status",String(record.status||"new").replaceAll("_"," ")],["Received",record.created_at?new Date(record.created_at).toLocaleString():"—"]];
        modal.innerHTML='<div class="stc-admin-edit-card"><div class="stc-admin-panel-heading"><div><span class="stc-admin-eyebrow">CUSTOMER ENQUIRY</span><h3>'+esc(record.subject||"Enquiry details")+'</h3></div><button type="button" id="stcEnquiryClose" aria-label="Close">×</button></div><div class="stc-profile-detail-grid">'+details.map(([label,value])=>'<div><small>'+esc(label)+'</small><strong>'+esc(value??"—")+'</strong></div>').join("")+'</div><section><h4>Message</h4><p>'+esc(record.message||"No message supplied.")+'</p></section><div class="stc-admin-edit-actions"><a class="stc-admin-edit-button" href="mailto:'+esc(record.email)+'?subject='+encodeURIComponent("Re: "+(record.subject||"Your STC enquiry"))+'">Reply by email</a><button type="button" class="stc-admin-edit-cancel" id="stcEnquiryDone">Close</button></div></div>';
        modal.classList.remove("hidden");const close=()=>modal.classList.add("hidden");$("#stcEnquiryClose",modal).onclick=close;$("#stcEnquiryDone",modal).onclick=close;return;
      }
      const studentView=event.target.closest("[data-student-view-id]");
      if(studentView&&resource==="students"){const record=items.find(item=>String(item.user_id)===studentView.dataset.studentViewId);if(!record)return;const fields=[["Full name",record.full_name],["Email",record.email],["Email verified",record.email_verified?"Yes":"No"],["Student number",record.student_number],["Phone",record.phone],["Institution",record.institution],["Department",record.department],["Study level",record.study_level],["Training enrolments",record.training_count],["Completed projects",record.completed_projects_count],["Registered",record.created_at?new Date(record.created_at).toLocaleDateString():"—"]];const modal=$("#stcProfileViewModal",rootEl);modal.innerHTML='<div class="stc-admin-edit-card"><div class="stc-admin-panel-heading"><h3>Student details</h3><button type="button" id="stcProfileViewClose" aria-label="Close">×</button></div><div class="stc-profile-detail-grid">'+fields.map(([label,value])=>'<div><small>'+esc(label)+'</small><strong>'+esc(value??"—")+'</strong></div>').join("")+'</div><div class="stc-admin-edit-actions"><button type="button" class="stc-admin-edit-cancel" id="stcProfileViewDone">Close</button></div></div>';modal.classList.remove("hidden");const close=()=>modal.classList.add("hidden");$("#stcProfileViewClose",modal).onclick=close;$("#stcProfileViewDone",modal).onclick=close;return;}
      const view=event.target.closest("[data-profile-view-id]");if(!view||resource!=="profiles")return;
      const record=items.find(item=>String(item.user_id)===view.dataset.profileViewId);if(!record)return;
      const modal=$("#stcProfileViewModal",rootEl);if(!modal)return;
      const fields=[["Full name",record.full_name],["Email",record.email],["Account type",record.account_type],["Phone",record.phone],["Company",record.company],["Institution",record.institution],["Department",record.department],["Study level",record.study_level],["Student number",record.student_number],["Email verification",record.email_verified?"Verified":"Unverified"],["Profile record",record.has_profile?"Exists":"Not created"],["Profile completion",record.profile_complete?"Complete":"Incomplete"],["Staff role",record.staff_role],["Staff access",record.staff_role?(record.staff_active?"Active":"Suspended"):"No staff role"],["Registered",record.created_at?new Date(record.created_at).toLocaleString():"—"]];
      modal.innerHTML='<div class="stc-admin-edit-card"><div class="stc-admin-panel-heading"><h3>Profile details</h3><button type="button" id="stcProfileViewClose" aria-label="Close">×</button></div><div class="stc-profile-detail-grid">'+fields.map(([label,value])=>'<div><small>'+esc(label)+'</small><strong>'+esc(value??"—")+'</strong></div>').join("")+'</div><div class="stc-admin-edit-actions"><button type="button" class="stc-admin-edit-cancel" id="stcProfileViewDone">Close</button></div></div>';
      modal.classList.remove("hidden");const close=()=>modal.classList.add("hidden");$("#stcProfileViewClose",modal).onclick=close;$("#stcProfileViewDone",modal).onclick=close;
    });
    renderRows();
  }


  const adminCreateFields = {
    enquiries:{fields:["name","email","phone","service","subject","message"],required:["name","email","service","message"],defaults:{}},
    projects:{fields:["client_user_id","title","description","service","status","progress","priority","start_date","due_date","budget_amount","currency","project_manager","assigned_team","deliverables","internal_notes"],required:["client_user_id","title"],defaults:{status:"pending",progress:0,priority:"normal",currency:"NGN"}},
    quotes:{fields:["client_user_id","enquiry_id","reference","title","description","scope_of_work","amount","subtotal","discount_amount","tax_rate","tax_amount","currency","payment_terms","terms_conditions","status","valid_until"],required:["client_user_id","title","amount","currency"],defaults:{currency:"NGN",status:"draft",discount_amount:0,tax_rate:0,tax_amount:0}},
    invoices:{fields:["client_user_id","project_id","quote_id","reference","description","amount","currency","status","due_date"],required:["client_user_id","description","amount","currency"],defaults:{currency:"NGN",status:"pending"}},
    tickets:{fields:["client_user_id","subject","message","status","priority"],required:["client_user_id","subject","message"],defaults:{status:"open",priority:"normal"}},
    services:{fields:["slug","name","summary","description","active","sort_order"],required:["slug","name"],defaults:{active:true,sort_order:0}},
    posts:{fields:["title","slug","excerpt","body","status","published_at"],required:["title","body"],defaults:{status:"draft"}},
    portfolio:{fields:["title","slug","category","summary","details","url","featured"],required:["title"],defaults:{featured:false}}
    ,profiles:{fields:["full_name","phone","company","account_type","institution","department","study_level","student_number"],required:["full_name","account_type"],defaults:{}},students:{fields:["full_name","phone","institution","department","study_level","student_number"],required:["full_name","institution","department","study_level"],defaults:{}},clients:{fields:["full_name","phone","company"],required:["full_name"],defaults:{}},enrollments:{fields:["user_id","course_name","mode","institution","department","study_level","placement_duration","start_date","status"],required:["user_id","course_name"],defaults:{mode:"onsite",status:"pending"}}
  };
  function resourceCreateField(key,required,defaults,resource) {
    const label=esc(key.replaceAll("_"," "));
    const dropdown=resourceSelectField(key,defaults[key],required.includes(key),resource);if(dropdown)return dropdown;
    if(key==="user_id"&&defaults.studentPicker) return '<label class="stc-field">Student<select name="user_id" id="stcEnrollmentStudent" required><option value="">Loading students…</option></select></label>';
    if(key==="client_user_id"&&["projects","quotes","invoices"].includes(resource)) return '<label class="stc-field">Client account<select name="client_user_id" id="'+(resource==="projects"?"stcProjectClient":resource==="quotes"?"stcQuoteClient":"stcInvoiceClient")+'" required><option value="">Loading clients…</option></select></label>';
    if(key==="enquiry_id"&&resource==="quotes") return '<label class="stc-field">Related enquiry (optional)<select name="enquiry_id" id="stcQuoteEnquiry"><option value="">No linked enquiry</option></select></label>';
    if(typeof defaults[key]==="boolean") return '<label class="stc-field stc-admin-edit-check"><input type="checkbox" name="'+esc(key)+'" '+(defaults[key]?'checked':'')+'> '+label+'</label>';
    const long=["description","summary","excerpt","body","details","message","deliverables","internal_notes","scope_of_work","payment_terms","terms_conditions"].includes(key);
    const type=["amount","progress","sort_order","enquiry_id","project_id","quote_id","budget_amount","subtotal","discount_amount","tax_rate","tax_amount"].includes(key)?"number":["start_date","due_date","valid_until","published_at"].includes(key)?"date":"text";
    const value=defaults[key]??"";
    const rows=key==="body"||key==="details"?10:key==="excerpt"||key==="summary"?4:3;const control=long?'<textarea name="'+esc(key)+'" rows="'+rows+'" '+(required.includes(key)?"required":"")+'></textarea>':'<input name="'+esc(key)+'" type="'+type+'" value="'+esc(value)+'" '+(required.includes(key)?"required":"")+' '+(type==="number"?'step="any"':'')+'>';
    return '<label class="stc-field">'+label+control+'</label>';
  }
  function bindAdminMediaUpload() {
    const form=$("#stcMediaUploadForm",root()),fileInput=$("#stcMediaUploadFile",root()),preview=$("#stcMediaUploadPreview",root()),status=$("#stcMediaUploadStatus",root());
    if(!form||!fileInput||!preview)return;
    let selectedFile=null;
    fileInput.addEventListener("change",()=>{
      selectedFile=fileInput.files?.[0]||null;
      if(!selectedFile){preview.innerHTML="<span>Image preview will appear here</span>";return;}
      if(!/^image\/(jpeg|png|webp|gif)$/.test(selectedFile.type)||selectedFile.size>8*1024*1024){selectedFile=null;fileInput.value="";preview.innerHTML="<span>Please choose a JPG, PNG, WEBP or GIF image under 8 MB.</span>";if(status)status.textContent="Unsupported image or file exceeds 8 MB.";return;}
      const reader=new FileReader();reader.onload=()=>{preview.innerHTML='<img src="'+esc(String(reader.result||""))+'" alt="Selected media preview">';};reader.readAsDataURL(selectedFile);
      if(status)status.textContent="";
    });
    form.addEventListener("submit",async event=>{
      event.preventDefault();const button=form.querySelector('[type="submit"]');
      if(!selectedFile){if(status)status.textContent="Choose an image to upload.";return;}
      button.disabled=true;if(status)status.textContent="Preparing image…";
      try{
        const dataUrl=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result||""));reader.onerror=()=>reject(new Error("The selected image could not be read."));reader.readAsDataURL(selectedFile);});
        const data=Object.fromEntries(new FormData(form).entries());
        await request("/api/admin/media/upload",{method:"POST",body:JSON.stringify({title:data.title,category:data.category,description:data.description||"",filename:selectedFile.name,content_type:selectedFile.type,base64:dataUrl,is_featured:form.elements.is_featured.checked,is_published:form.elements.is_published.checked})});
        toast("Media uploaded successfully.");await renderDashboard();
      }catch(error){if(status)status.textContent=error.message||"Media upload failed.";button.disabled=false;}
    });
  }
  function bindAdminCreate(resource) {
    const config=adminCreateFields[resource]; if(!config)return;
    const button=$("#stcAdminCreateButton"), modal=$("#stcAdminCreateModal",root());
    if(!button||!modal)return;
    const isPerson=["profiles","students","clients"].includes(resource);
    button.addEventListener("click",async()=>{
      const createDefaults=resource==="enrollments"?{...(config.defaults||{}),studentPicker:true}:(config.defaults||{});
      const fields=config.fields.map(key=>resourceCreateField(key,config.required,createDefaults,resource)).join("");
      const modePicker=isPerson?'<label class="stc-field">How would you like to add this person?<select id="stcPersonMode" name="mode"><option value="create_account">Create a new login account and record</option><option value="record_only">Create a record only (no login)</option><option value="link_existing">Link an existing STC login account</option></select><small class="stc-staff-account-help">You can link a login later if the person is added without one.</small></label>':' ';
      const accountPicker=isPerson?'<div id="stcPersonAccountWrap" hidden style="display:none"><label class="stc-field">Existing STC login account<select id="stcProfileUserId" name="user_id"><option value="">Choose an existing STC account</option></select></label></div>':'';
      const credentials=isPerson?'<div id="stcPersonCredentials"><label class="stc-field">Email address<input name="email" type="email" autocomplete="off"></label><label class="stc-field" id="stcPersonPasswordWrap">Temporary password<input name="password" type="password" minlength="10" maxlength="128" autocomplete="new-password"><small class="stc-staff-account-help">At least 10 characters. Share it securely with the account owner.</small></label></div>':'';
      modal.innerHTML='<div class="stc-admin-edit-card"><div class="stc-admin-panel-heading"><h3>Add '+esc(resourceNames[resource]||resource)+'</h3><button type="button" id="stcAdminCreateClose" aria-label="Close">×</button></div><form id="stcAdminCreateForm">'+modePicker+accountPicker+credentials+fields+'<div class="stc-admin-edit-actions"><button type="button" class="stc-admin-edit-cancel" id="stcAdminCreateCancel">Cancel</button><button type="submit" class="stc-auth-submit">Create record</button></div><p id="stcAdminCreateStatus" class="stc-account-status" aria-live="polite"></p></form></div>';
      modal.classList.remove("hidden");
      if(resource==="enrollments"){const select=$("#stcEnrollmentStudent",modal);request("/api/admin/enrollments/students").then(data=>{const students=data.items||[];select.innerHTML='<option value="">Choose a student</option>'+students.map(x=>'<option value="'+esc(x.user_id)+'">'+esc(x.full_name||x.email||"Student")+(x.student_number?" - "+esc(x.student_number):"")+(x.email?" / "+esc(x.email):"")+"</option>").join("");if(!students.length)select.innerHTML='<option value="">No student profiles found</option>';}).catch(error=>{select.innerHTML='<option value="">Could not load students</option>';window.alert(error.message);});}
      if(["projects","quotes","invoices"].includes(resource)){const select=$(resource==="projects"?"#stcProjectClient":resource==="quotes"?"#stcQuoteClient":"#stcInvoiceClient",modal);Promise.all([request("/api/admin/clients"),resource==="invoices"?request("/api/admin/enrollments/students"):Promise.resolve({items:[]})]).then(([data,studentData])=>{const clients=data.items||[],students=studentData.items||[];const clientOptions=clients.filter(x=>x.user_id).map(x=>'<option value="'+esc(x.user_id)+'">'+esc(x.full_name||x.email||"Client")+(x.company?" · "+esc(x.company):"")+(x.email?" / "+esc(x.email):"")+"</option>").join("");const studentOptions=students.map(x=>'<option value="'+esc(x.user_id)+'">STUDENT · '+esc(x.full_name||x.email||"Student")+(x.student_number?" · "+esc(x.student_number):"")+(x.email?" / "+esc(x.email):"")+"</option>").join("");select.innerHTML='<option value="">Choose '+(resource==="invoices"?"a client or student":"a client")+'</option>'+clientOptions+(resource==="invoices"?'<optgroup label="STC students">'+studentOptions+'</optgroup>':"");if(!clientOptions&&!studentOptions)select.innerHTML='<option value="">No linked accounts found</option>';}).catch(error=>{select.innerHTML='<option value="">Could not load accounts</option>';window.alert(error.message);});}
      if(resource==="quotes"){const select=$("#stcQuoteEnquiry",modal);request("/api/admin/enquiries").then(data=>{const enquiries=data.items||[];select.innerHTML='<option value="">No linked enquiry</option>'+enquiries.map(x=>'<option value="'+esc(x.id)+'">'+esc(x.name||"Enquiry")+' · '+esc(x.service||"")+' · '+esc(x.subject||"")+'</option>').join("");}).catch(error=>{select.innerHTML='<option value="">Could not load enquiries</option>';});}
      const close=()=>modal.classList.add("hidden");
      $("#stcAdminCreateClose",modal).onclick=close;$("#stcAdminCreateCancel",modal).onclick=close;
      const modeSelect=$("#stcPersonMode",modal);
      const syncMode=()=>{if(!isPerson)return;const mode=modeSelect.value;const accountWrap=$("#stcPersonAccountWrap",modal),credentialsWrap=$("#stcPersonCredentials",modal),passwordWrap=$("#stcPersonPasswordWrap",modal),accountSelect=$("#stcProfileUserId",modal),emailInput=modal.querySelector('[name="email"]'),passwordInput=modal.querySelector('[name="password"]');accountWrap.hidden=mode!=="link_existing";accountWrap.style.display=mode==="link_existing"?"block":"none";credentialsWrap.hidden=mode==="link_existing"||mode==="record_only";passwordWrap.hidden=mode!=="create_account";accountSelect.required=mode==="link_existing";emailInput.required=mode==="create_account";passwordInput.required=mode==="create_account";};
      if(isPerson){
        modeSelect.addEventListener("change",syncMode);syncMode();
        const selected=$("#stcProfileUserId",modal);
        const loadEligibleAccounts=async()=>{if(selected.dataset.loaded==="yes")return;try{const endpoint=resource==="students"?"students":resource==="clients"?"clients":"profiles";const data=await request("/api/admin/"+endpoint+"/accounts");const accounts=data.accounts||[];selected.innerHTML='<option value="">Choose an existing STC account</option>'+accounts.map(item=>'<option value="'+esc(item.user_id)+'">'+esc(item.name||item.full_name||item.email||"Name not provided")+' — '+esc(item.email||"")+'</option>').join("");if(!accounts.length)selected.innerHTML='<option value="">No eligible accounts available</option>';selected.dataset.loaded="yes";}catch(error){selected.innerHTML='<option value="">Could not load accounts: '+esc(error.message)+'</option>';}};modeSelect.addEventListener("change",()=>{syncMode();if(modeSelect.value==="link_existing")loadEligibleAccounts();});
      }
      $("#stcAdminCreateForm",modal).addEventListener("submit",async event=>{
        event.preventDefault();
        const form=event.currentTarget,submit=$('button[type="submit"]',form);submit.disabled=true;submit.textContent="Creating…";
        const payload={...config.defaults};
        for(const key of config.fields){const input=form.elements.namedItem(key);if(!input)continue;if(input.type==="checkbox")payload[key]=input.checked;else if(input.value.trim()==="")continue;else if(input.type==="number")payload[key]=Number(input.value);else payload[key]=input.value.trim();}
        try{
          if(isPerson){payload.resource=resource;payload.mode=modeSelect.value;payload.user_id=$("#stcProfileUserId",modal)?.value||"";payload.email=form.elements.namedItem("email")?.value.trim()||"";payload.password=form.elements.namedItem("password")?.value||"";if(payload.mode==="link_existing"&&!payload.user_id)throw new Error("Choose an existing STC login account.");if(payload.mode==="create_account"&&(!payload.email||!payload.password))throw new Error("Enter an email address and temporary password.");}
          await request(isPerson?"/api/admin/people":"/api/admin/"+encodeURIComponent(resource),{method:"POST",body:JSON.stringify(payload)});modal.classList.add("hidden");await renderDashboard();
        }catch(error){const status=$("#stcAdminCreateStatus",modal);status.textContent=error.message;status.classList.add("is-error");}
        finally{submit.disabled=false;submit.textContent="Create record";}
      });
    });
  }


  function bindCertificateModule(items) {
    const rootEl=root(),issueButton=$("#stcAdminCreateButton",rootEl);const externalButton=$("#stcExternalCertificateButton",rootEl);
    const signatureForm=$("#stcCertificateSignatureForm",rootEl),signaturePreview=$("#stcCertificateSignaturePreview",rootEl),canvas=$("#stcCertificateSignatureCanvas",rootEl);
    let signatureFile=null,signatureDrawn=false,hasSavedSignature=false,profiles=[],enrollments=[],projects=[],savedSignatureUrl="",savedSignerName="Vincent Stanley Azubuike",savedSignerTitle="Founder & Chief Executive Officer";
    const setStatus=(message,bad=false)=>{const el=$("#stcCertificateSignatureStatus",rootEl);if(el){el.textContent=message;el.classList.toggle("is-error",bad);el.classList.toggle("is-success",!bad&&Boolean(message));}};
    const ctx=canvas?.getContext("2d");
    if(ctx){ctx.lineWidth=5;ctx.lineCap="round";ctx.lineJoin="round";ctx.strokeStyle="#172554";}
    const point=e=>{const r=canvas.getBoundingClientRect();return{x:(e.clientX-r.left)*canvas.width/r.width,y:(e.clientY-r.top)*canvas.height/r.height};};
    let drawing=false,signatureSaving=false;
    const saveSignature=async (includeImage=true)=>{
      if(signatureSaving)return;signatureSaving=true;
      try{
        const signer_name=signatureForm?.elements.namedItem("signer_name")?.value.trim()||savedSignerName;
        const signer_title=signatureForm?.elements.namedItem("signer_title")?.value.trim()||savedSignerTitle;
        if(!signer_name||!signer_title)throw new Error("Enter your official name and title.");
        let base64=null;
        if(includeImage&&signatureFile)base64=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(new Error("Could not read PNG signature."));r.readAsDataURL(signatureFile);});
        else if(includeImage&&signatureDrawn)base64=canvas.toDataURL("image/png");
        await request("/api/admin/signature",{method:"PUT",body:JSON.stringify({signer_name,signer_title})});
        if(base64)await request("/api/admin/signature/upload",{method:"POST",body:JSON.stringify({base64,signer_name,signer_title})});
        const refreshed=await request("/api/admin/signature");savedSignatureUrl=refreshed.signature_url||savedSignatureUrl;hasSavedSignature=Boolean(refreshed.signature?.signature_key);
        savedSignerName=signer_name;savedSignerTitle=signer_title;signatureFile=null;signatureDrawn=false;
        if($("#stcCertificateSignatureFile",rootEl))$("#stcCertificateSignatureFile",rootEl).value="";
        if(ctx)ctx.clearRect(0,0,canvas.width,canvas.height);
        if(signaturePreview)signaturePreview.innerHTML=savedSignatureUrl?'<img src="'+esc(savedSignatureUrl)+'" alt="Saved official signature"><span>Automatically saved and ready for all new certificates.</span>':'Your official details have been saved.';
        setStatus("Saved automatically. Your signature and details will be used on new certificates.");
      }catch(error){setStatus(error.message,true);}
      finally{signatureSaving=false;}
    };
    canvas?.addEventListener("pointerdown",e=>{drawing=true;signatureDrawn=true;canvas.setPointerCapture(e.pointerId);const p=point(e);ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.lineTo(p.x+.1,p.y+.1);ctx.stroke();});
    canvas?.addEventListener("pointermove",e=>{if(!drawing)return;const p=point(e);ctx.lineTo(p.x,p.y);ctx.stroke();});
    const finish=()=>{if(drawing){drawing=false;if(signaturePreview)signaturePreview.textContent="Signature captured. Saving automatically…";saveSignature(true);}};
    canvas?.addEventListener("pointerup",finish);canvas?.addEventListener("pointercancel",finish);
    $("#stcCertificateSignatureClear",rootEl)?.addEventListener("click",()=>{if(ctx)ctx.clearRect(0,0,canvas.width,canvas.height);signatureDrawn=false;if(signaturePreview)signaturePreview.textContent="Pad cleared. Your previously saved signature remains active until a new signature is saved.";});
    const fileInput=$("#stcCertificateSignatureFile",rootEl);
    fileInput?.addEventListener("change",()=>{const file=fileInput.files?.[0]||null;if(!file)return;if(file.type!=="image/png"||file.size>1024*1024){fileInput.value="";setStatus("Choose a PNG image smaller than 1 MB.",true);return;}signatureFile=file;const reader=new FileReader();reader.onload=()=>{if(signaturePreview)signaturePreview.innerHTML='<img src="'+esc(reader.result)+'" alt="Signature preview"><span>Uploading and saving your new signature…</span>';saveSignature(true);};reader.readAsDataURL(file);});
    signatureForm?.elements.namedItem("signer_name")?.addEventListener("change",()=>saveSignature(false));
    signatureForm?.elements.namedItem("signer_title")?.addEventListener("change",()=>saveSignature(false));
    signatureForm?.addEventListener("submit",async event=>{event.preventDefault();await saveSignature(true);});
    const courseThemes={"Web Development":"tech-blue","Graphic Design":"creative-violet","UI/UX Design":"minimal-teal","Digital Marketing":"growth-orange","Data Analysis":"data-indigo","Computer Appreciation":"classic-navy","Microsoft Office":"office-blue","CorelDRAW":"design-red","Canva":"canva-purple","Video Editing":"cinema-charcoal","Programming":"code-emerald","Cybersecurity":"cyber-slate","Computer Networking":"network-cyan","SIWES Industrial Training":"classic-gold","SIWES Placement Programme":"classic-gold","Other / Not listed":"classic-gold","Frontend Development":"neon-blue","Backend Development":"code-emerald","Python Programming":"python-gold","JavaScript":"javascript-yellow","Database Management":"database-blue","Photography":"photo-rose","Motion Graphics":"motion-purple","UI Design":"minimal-teal","Digital Literacy":"classic-navy","Computer Hardware":"hardware-graphite"};
    const templates=[["tech-blue","Executive Blue"],["creative-violet","Creative Violet"],["minimal-teal","Modern Teal"],["growth-orange","Achievement Orange"],["data-indigo","Data Indigo"],["classic-navy","Classic Navy"],["office-blue","Professional Blue"],["design-red","Creative Red"],["canva-purple","Canva Purple"],["cinema-charcoal","Cinema Charcoal"],["code-emerald","Code Emerald"],["cyber-slate","Cyber Slate"],["network-cyan","Network Cyan"],["classic-gold","Heritage Gold"],["project-gold","Project Gold"],["neon-blue","Digital Neon"],["python-gold","Python Gold"],["javascript-yellow","JavaScript Gold"],["database-blue","Database Blue"],["photo-rose","Photography Rose"],["motion-purple","Motion Purple"],["hardware-graphite","Graphite Prestige"]];
    const themeFor=course=>courseThemes[course]||"classic-gold";
    const courseNames=["SIWES Industrial Training","SIWES Placement Programme","Web Development","Graphic Design","UI/UX Design","Digital Marketing","Data Analysis","Computer Appreciation","Microsoft Office","CorelDRAW","Canva","Video Editing","Programming","Cybersecurity","Computer Networking","SIWES Industrial Training","SIWES Placement Programme","Frontend Development","Backend Development","Python Programming","JavaScript","Database Management","Photography","Motion Graphics","UI Design","Digital Literacy","Computer Hardware","Other / Not listed"];
    const titleOptions=[...new Set(["Certificate of Completion","Certificate of Achievement","Certificate of Proficiency","Certificate of Competence","Certificate of Excellence","Certificate of Participation","Professional Training Certificate","Advanced Skills Certificate","Certificate of Project Completion","Certificate of Service","Certificate of Internship Completion","Certificate of Mastery",...items.map(x=>x.certificate_title).filter(Boolean)])];
    const gradeOptions=["Completed","Pass","Merit","Credit","Distinction","Excellent","Very Good","Good","Satisfactory","Proficient","Outstanding","Not Applicable"];
    const dateLabel=value=>value?new Date(value+"T00:00:00").toLocaleDateString():"";
    const generatedDescription=(kind,source,course)=>{if(kind==="course"){const start=source?.start_date||"",end=source?.end_date||source?.completion_date||"",duration=source?.placement_duration||source?.duration||"";const period=start?(end?"from "+dateLabel(start)+" to "+dateLabel(end):"commencing "+dateLabel(start)):"";return "This certifies that the recipient has successfully completed the "+(duration?duration+" ":"")+(course||"training")+" programme at Stanley Tech Connect, demonstrating practical knowledge and applied skills"+(period?" during the period "+period:"")+". The programme included guided instruction, practical exercises and competency-based learning."+(String(course||"").toUpperCase().includes("SIWES")?" This industrial training placement provided supervised workplace exposure and practical experience relevant to the recipient’s field of study.":""); }const name=source?.title||source?.project_name||"client project";return "This certifies the successful completion and delivery of "+name+" for a Stanley Tech Connect client, following the agreed project requirements, implementation activities and completion review.";};
    const templatePreview=(recipient,programme,title,theme,description)=>{const previewNo="STC-CERT-"+(type.value==="course"?"INT":"CLT")+"-"+new Date().getFullYear()+"-PREVIEW",previewUrl=window.location.origin+"/?verify="+encodeURIComponent(previewNo),previewQr="https://api.qrserver.com/v1/create-qr-code/?size=120x120&margin=2&data="+encodeURIComponent(previewUrl);return '<div class="stc-certificate-preview '+theme+'"><div class="stc-certificate-preview-inner"><div class="stc-preview-top"><div class="stc-preview-brand"><img src="/assets/logo.png" alt="STC logo"><span>STANLEY TECH CONNECT</span><small>LEARN · CREATE · INNOVATE</small></div><span class="stc-preview-seal">STC<br><small>OFFICIAL</small></span></div><div class="stc-preview-content"><span class="stc-certificate-kicker">CERTIFICATE OF RECOGNITION</span><h2>'+esc(title||"Certificate of Completion")+'</h2><p class="stc-preview-intro">This certificate is proudly presented to</p><h3>'+esc(recipient||"Recipient name")+'</h3><div class="stc-preview-ornament"></div><p class="stc-preview-intro">in recognition of successfully completing</p><h4>'+esc(programme||"Training Programme")+'</h4><p class="stc-preview-description">'+esc(description||"")+'</p></div><div class="stc-preview-bottom"><div class="stc-preview-sign"><strong>'+esc(savedSignerName)+'</strong><span>'+esc(savedSignerTitle)+'</span><small>AUTHORISED SIGNATORY</small></div><div class="stc-preview-meta"><img src="'+esc(previewQr)+'" alt="QR code preview"><strong>'+previewNo+'</strong><small>PREVIEW NUMBER · SCAN AFTER ISSUE</small></div></div></div></div>';};
    const loadOptions=async()=>{const results=await Promise.all([request("/api/admin/profiles"),request("/api/admin/enrollments"),request("/api/admin/projects"),request("/api/admin/signature")]);profiles=results[0].items||[];enrollments=(results[1].items||[]).filter(x=>x.status==="completed");projects=(results[2].items||[]).filter(x=>x.status==="completed");const sig=results[3].signature||{};hasSavedSignature=Boolean(sig.signature_key);savedSignatureUrl=results[3].signature_url||"";savedSignerName=sig.signer_name||"Vincent Stanley Azubuike";savedSignerTitle=sig.signer_title||"Founder & Chief Executive Officer";if(signatureForm){signatureForm.elements.namedItem("signer_name").value=savedSignerName;signatureForm.elements.namedItem("signer_title").value=savedSignerTitle;}if(signaturePreview&&!signatureDrawn&&!signatureFile)signaturePreview.innerHTML=savedSignatureUrl?'<img src="'+esc(savedSignatureUrl)+'" alt="Saved official signature"><span>Saved signature — reused automatically on future certificates.</span>':'Your name and title are ready. Draw or upload your signature; it will save automatically.';};
    issueButton?.addEventListener("click",async()=>{
      issueButton.disabled=true;
      try{
        if(!profiles.length||(!enrollments.length&&!projects.length))await loadOptions();
        const modal=$("#stcAdminCreateModal",rootEl);
        modal.innerHTML='<div class="stc-admin-edit-card stc-certificate-issue-card"><div class="stc-admin-panel-heading"><div><span class="stc-admin-eyebrow">STC CERTIFICATE STUDIO</span><h3>Issue certificates</h3><p>Filter completed learning or client work, select one or multiple recipients, then issue individually or in bulk.</p></div><button type="button" id="stcCertificateIssueClose" aria-label="Close">×</button></div><form id="stcCertificateIssueForm" class="stc-certificate-issue-form"><label class="stc-field">Certificate category<select name="certificate_type" id="stcCertificateType"><option value="course">Training course</option><option value="service">Client project / service</option></select></label><label class="stc-field">Course category<select id="stcCertificateCategory"><option value="">All course categories</option><option value="SIWES Students">SIWES Students</option>'+courseNames.map(x=>'<option>'+esc(x)+'</option>').join("")+'</select></label><label class="stc-field">Course / project filter<select id="stcCertificateCourse"><option value="">All courses / projects</option></select></label><label class="stc-field">Completion month<select id="stcCertificateMonth"><option value="">All months</option>'+Array.from({length:12},(_,i)=>'<option value="'+(i+1)+'">'+new Date(2000,i,1).toLocaleString("en",{month:"long"})+'</option>').join("")+'</select></label><label class="stc-field">Completion year<select id="stcCertificateYear"><option value="">All years</option>'+Array.from(new Set([...enrollments,...projects].map(x=>new Date(x.completion_date||x.updated_at||x.created_at||x.start_date||Date.now()).getFullYear()))).sort((a,b)=>b-a).map(y=>'<option>'+y+'</option>').join("")+'</select></label><div class="stc-certificate-recipient-tools"><strong>Eligible recipients</strong><span id="stcCertificateRecipientCount">0 selected</span><button type="button" id="stcCertificateSelectAll" class="stc-admin-edit-button">Select all filtered</button><button type="button" id="stcCertificateClearAll" class="stc-admin-edit-button">Clear selection</button></div><div id="stcCertificateRecipientList" class="stc-certificate-recipient-list"></div><label class="stc-field">Certificate title<select name="certificate_title" id="stcCertificateTitle" required>'+titleOptions.map(x=>'<option>'+esc(x)+'</option>').join("")+'</select></label><label class="stc-field">Programme / project name<select name="programme" id="stcCertificateProgramme" required><option value="">Select course or project</option></select></label><label class="stc-field">Grade / result<select name="grade" id="stcCertificateGrade">'+gradeOptions.map(x=>'<option>'+esc(x)+'</option>').join("")+'</select></label><label class="stc-field">Programme start date<input type="date" name="period_start_date" id="stcCertificateStartDate"></label><label class="stc-field">Programme end date<input type="date" name="period_end_date" id="stcCertificateEndDate"></label><label class="stc-field">Auto-generated description<textarea name="description" id="stcCertificateDescription" rows="4" maxlength="2000"></textarea></label><label class="stc-field stc-certificate-method-field">Certificate design<select name="template_key" id="stcCertificateTemplate">'+templates.map(([v,l])=>'<option value="'+v+'">'+l+'</option>').join("")+'</select><small>Defaults to a design matched to the course. You can choose another design.</small></label><div id="stcCertificateDesignedPanel" class="stc-certificate-designed-panel"><div class="stc-certificate-template-label"><strong>Live certificate preview</strong><span id="stcCertificateTemplateName">Executive Blue</span></div><div id="stcCertificateLivePreview"></div></div><label class="stc-field stc-certificate-method-field">Certificate source<select name="certificate_method" id="stcCertificateMethod"><option value="designed">Use STC designed certificate</option><option value="uploaded">Upload my own finished certificate</option></select></label><div id="stcCertificateUploadPanel" class="stc-certificate-upload-panel hidden"><label class="stc-field">Upload finished certificate (PDF, PNG or JPG)<input type="file" id="stcCertificateCustomFile" accept="application/pdf,image/png,image/jpeg"></label><p>Files are stored privately in the STC Certificates Uploads folder and linked to each issued record. Upload a finished, signed certificate when using this option.</p></div><div class="stc-admin-edit-actions"><button type="button" class="stc-admin-edit-cancel" id="stcCertificateIssueCancel">Cancel</button><button type="submit" class="stc-auth-submit">Issue selected certificates</button></div><p id="stcCertificateIssueStatus" class="stc-account-status" aria-live="polite"></p></form></div>';
        modal.classList.remove("hidden");
        const $m=sel=>modal.querySelector(sel),type=$m("#stcCertificateType"),category=$m("#stcCertificateCategory"),course=$m("#stcCertificateCourse"),month=$m("#stcCertificateMonth"),year=$m("#stcCertificateYear"),list=$m("#stcCertificateRecipientList"),count=$m("#stcCertificateRecipientCount"),title=$m("#stcCertificateTitle"),programme=$m("#stcCertificateProgramme"),grade=$m("#stcCertificateGrade"),startDate=$m("#stcCertificateStartDate"),endDate=$m("#stcCertificateEndDate"),description=$m("#stcCertificateDescription"),template=$m("#stcCertificateTemplate"),preview=$m("#stcCertificateLivePreview"),templateName=$m("#stcCertificateTemplateName"),method=$m("#stcCertificateMethod"),uploadPanel=$m("#stcCertificateUploadPanel"),customFile=$m("#stcCertificateCustomFile");
        const selectedIds=new Set();let descriptionIsAuto=true;
        const close=()=>modal.classList.add("hidden");$m("#stcCertificateIssueClose").onclick=close;$m("#stcCertificateIssueCancel").onclick=close;
        const records=()=>type.value==="course"?enrollments:projects;
        const recordUser=x=>type.value==="course"?x.user_id:x.client_user_id;
        const recordDate=x=>x.completion_date||x.updated_at||x.created_at||x.start_date||"";
        const filteredRecords=()=>records().filter(x=>(!category.value||type.value!=="course"||(category.value==="SIWES Students"?String(x.course_name||"").toUpperCase().includes("SIWES"):x.course_name===category.value))&&(!course.value||(type.value==="course"?x.course_name===course.value:(x.title||"")===course.value))&&(!month.value||new Date(recordDate(x)).getMonth()+1===Number(month.value))&&(!year.value||new Date(recordDate(x)).getFullYear()===Number(year.value)));
        const eligibleProfiles=()=>{const ids=new Set(filteredRecords().map(recordUser));return profiles.filter(p=>p.user_id&&ids.has(p.user_id)&&((type.value==="course"&&p.account_type==="student")||(type.value==="service"&&p.account_type==="client")));};
        const matchingRecord=userId=>filteredRecords().find(x=>String(recordUser(x))===String(userId));
        const updatePreview=()=>{const firstId=[...selectedIds][0],p=profiles.find(x=>String(x.user_id)===String(firstId)),source=matchingRecord(firstId),courseName=type.value==="course"?(source?.course_name||"Training Programme"):"Client Project",theme=template.value||themeFor(courseName);templateName.textContent=templates.find(x=>x[0]===theme)?.[1]||theme;preview.innerHTML=templatePreview(p?.full_name||"Recipient name",programme.value,title.value,theme,description.value);};
        const refreshCourseOptions=()=>{const values=[...new Set(records().map(x=>type.value==="course"?x.course_name:(x.title||"Client project")).filter(Boolean))].sort();course.innerHTML='<option value="">All courses / projects</option>'+values.map(x=>'<option>'+esc(x)+'</option>').join("");};
        const refreshRecipients=()=>{const eligible=eligibleProfiles(),valid=new Set(eligible.map(x=>String(x.user_id)));for(const id of [...selectedIds])if(!valid.has(id))selectedIds.delete(id);list.innerHTML=eligible.length?eligible.map(p=>'<label class="stc-certificate-recipient-option"><input type="checkbox" data-certificate-recipient="'+esc(p.user_id)+'" '+(selectedIds.has(String(p.user_id))?'checked':'')+'><span><strong>'+esc(p.full_name||p.email||"STC recipient")+'</strong><small>'+esc(p.account_type==="student"?"Student":"Client")+' · '+esc(matchingRecord(p.user_id)?.course_name||matchingRecord(p.user_id)?.title||"Completed work")+'</small></span></label>').join(""):'<p class="stc-dash-empty">No completed recipients match these filters.</p>';count.textContent=selectedIds.size+" selected";};
        const refreshProgrammes=()=>{const values=[...new Set(filteredRecords().map(x=>type.value==="course"?x.course_name:(x.title||"Client project")).filter(Boolean))];programme.innerHTML='<option value="">Select programme / project</option>'+values.map(x=>'<option>'+esc(x)+'</option>').join("");if(values.length===1)programme.value=values[0];const first=filteredRecords()[0];if(first){const name=type.value==="course"?(first.course_name||"Training programme"):(first.title||"Client project");description.value=generatedDescription(type.value,first,name);descriptionIsAuto=true;template.value=themeFor(name);startDate.value=(first.start_date||first.created_at||"").slice(0,10);endDate.value=(first.completion_date||first.end_date||"").slice(0,10);}else{startDate.value="";endDate.value="";}refreshRecipients();updatePreview();};
        const refreshTitles=()=>{const current=category.value;const options=[...new Set([...titleOptions,...(current?[current+" Certificate of Completion",current+" Certificate of Achievement"]:[])])];const previous=title.value;title.innerHTML=options.map(x=>'<option>'+esc(x)+'</option>').join("");title.value=options.includes(previous)?previous:"Certificate of Completion";};
        const refreshAll=()=>{selectedIds.clear();refreshCourseOptions();refreshTitles();refreshRecipients();refreshProgrammes();};
        [type,category,month,year].forEach(el=>el.addEventListener("change",refreshAll));
        course.addEventListener("change",()=>{selectedIds.clear();refreshRecipients();refreshProgrammes();});
        list.addEventListener("change",e=>{const cb=e.target.closest("[data-certificate-recipient]");if(!cb)return;cb.checked?selectedIds.add(cb.dataset.certificateRecipient):selectedIds.delete(cb.dataset.certificateRecipient);count.textContent=selectedIds.size+" selected";updatePreview();});
        $m("#stcCertificateSelectAll").onclick=()=>{eligibleProfiles().forEach(p=>selectedIds.add(String(p.user_id)));refreshRecipients();updatePreview();};
        $m("#stcCertificateClearAll").onclick=()=>{selectedIds.clear();refreshRecipients();updatePreview();};
        programme.addEventListener("change",()=>{const source=filteredRecords().find(x=>(type.value==="course"?x.course_name:(x.title||"Client project"))===programme.value);if(source){description.value=generatedDescription(type.value,source,programme.value);descriptionIsAuto=true;}updatePreview();});
        [title,grade,template].forEach(el=>el.addEventListener("change",updatePreview));description.addEventListener("input",()=>{descriptionIsAuto=false;updatePreview();});
        method.addEventListener("change",()=>{const upload=method.value==="uploaded";uploadPanel.classList.toggle("hidden",!upload);$m("#stcCertificateDesignedPanel").classList.toggle("hidden",upload);customFile.required=upload;});
        refreshAll();
        $m("#stcCertificateIssueForm").addEventListener("submit",async event=>{
          event.preventDefault();const submit=event.currentTarget.querySelector('button[type="submit"]'),message=$m("#stcCertificateIssueStatus");
          if(!selectedIds.size){message.textContent="Select at least one recipient.";return;}
          if(!programme.value){message.textContent="Choose a programme or project name.";return;}
          let filePayload={};if(method.value==="uploaded"){const file=customFile.files?.[0];if(!file){message.textContent="Choose your finished certificate file.";return;}if(file.size>8*1024*1024){message.textContent="Certificate file must be 8 MB or smaller.";return;}filePayload.custom_file_name=file.name;filePayload.custom_file_base64=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(new Error("Could not read certificate file."));reader.readAsDataURL(file);});}
          submit.disabled=true;let success=0,failed=[];submit.textContent="Issuing "+selectedIds.size+"…";
          for(const user_id of [...selectedIds]){
            const source=matchingRecord(user_id);if(!source){failed.push(user_id);continue;}
            const p=profiles.find(x=>String(x.user_id)===String(user_id));
            const payload={user_id,certificate_type:type.value,certificate_title:title.value,programme:programme.value,grade:grade.value,description:descriptionIsAuto?generatedDescription(type.value,source,programme.value):description.value,period_start_date:startDate.value||source.start_date||"",period_end_date:endDate.value||source.completion_date||source.end_date||"",template_key:template.value,recipient_name:p?.full_name||"",...(type.value==="course"?{enrollment_id:source.id}:{project_id:source.id}),...filePayload};
            try{await request("/api/admin/certificates",{method:"POST",body:JSON.stringify(payload)});success++;}catch(error){failed.push((p?.full_name||user_id)+": "+error.message);}
          }
          submit.disabled=false;submit.textContent="Issue selected certificates";
          if(failed.length){message.textContent=success+" issued successfully. "+failed.length+" could not be issued: "+failed.slice(0,4).join("; ");message.classList.add("is-error");}
          else{message.textContent=success+" certificate(s) issued successfully.";message.classList.remove("is-error");}
          if(success){await renderDashboard();if(!failed.length)modal.classList.add("hidden");}
        });
      }catch(error){window.alert(error.message);}finally{issueButton.disabled=false;}
    });

    externalButton?.addEventListener("click",()=>{
      const modal=$("#stcAdminCreateModal",rootEl);if(!modal)return;
      modal.innerHTML='<div class="stc-admin-edit-card stc-certificate-issue-card"><div class="stc-admin-panel-heading"><div><span class="stc-admin-eyebrow">EXTERNAL CERTIFICATE SERVICE</span><h3>Register external certificate</h3><p>For individuals, schools, businesses and organisations. This is an STC-issued design credential, not proof of STC training completion.</p></div><button type="button" id="stcExternalClose" aria-label="Close">×</button></div><form id="stcExternalForm" class="stc-certificate-issue-form"><label class="stc-field">Recipient full name<input name="recipient_name" required maxlength="120"></label><label class="stc-field">Recipient email<input name="recipient_email" type="email" required maxlength="254"></label><label class="stc-field">Organisation / institution (optional)<input name="recipient_organisation" maxlength="180"></label><label class="stc-field">Certificate title<input name="certificate_title" required maxlength="160" value="Certificate of Recognition"></label><label class="stc-field">Programme / recognition description<input name="programme" required maxlength="180" placeholder="e.g. Certificate design and issuance"></label><label class="stc-field">Description<textarea name="description" rows="3" maxlength="2000"></textarea></label><label class="stc-field">Fee amount<input name="amount" type="number" min="1" step="0.01" required></label><label class="stc-field">Currency<select name="currency"><option>NGN</option><option>USD</option><option>GBP</option><option>EUR</option></select></label><label class="stc-field">Payment reference (optional until verified)<input name="payment_reference" maxlength="120"></label><label class="stc-field">Payment receipt (optional PDF, PNG or JPG)<input name="payment_receipt" id="stcExternalReceipt" type="file" accept="application/pdf,image/png,image/jpeg"></label><p class="stc-account-status">The order remains pending and cannot be publicly verified until you confirm payment. Use the payment reference from the bank or payment provider when confirming.</p><div class="stc-admin-edit-actions"><button type="button" class="stc-admin-edit-cancel" id="stcExternalCancel">Cancel</button><button type="submit" class="stc-auth-submit">Register external order</button></div><p id="stcExternalStatus" class="stc-account-status" aria-live="polite"></p></form></div>';
      modal.classList.remove("hidden");const close=()=>modal.classList.add("hidden");
      $("#stcExternalClose",modal).onclick=close;$("#stcExternalCancel",modal).onclick=close;
      $("#stcExternalForm",modal).addEventListener("submit",async ev=>{
        ev.preventDefault();const form=ev.currentTarget,button=form.querySelector('button[type="submit"]'),status=$("#stcExternalStatus",modal),payload=Object.fromEntries(new FormData(form).entries());payload.award_title=payload.award_title_preset==="custom"?payload.award_title:payload.award_title_preset;delete payload.award_title_preset;const receipt=form.elements.namedItem("payment_receipt")?.files?.[0];delete payload.payment_receipt;if(receipt){if(receipt.size>5*1024*1024){status.textContent="Payment receipt must be 5 MB or smaller.";return;}payload.receipt_name=receipt.name;payload.receipt_base64=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(new Error("Could not read payment receipt."));reader.readAsDataURL(receipt);});}
        button.disabled=true;button.textContent="Registering…";
        try{const result=await request("/api/admin/external-certificates",{method:"POST",body:JSON.stringify(payload)});status.textContent=result.message+" Certificate number: "+result.certificate.certificate_number;form.reset();await renderDashboard();}
        catch(error){status.textContent=error.message;status.classList.add("is-error");}
        finally{button.disabled=false;button.textContent="Register external order";}
      });
    });
    rootEl.addEventListener("click",async event=>{
      const button=event.target.closest("[data-external-confirm]");
      if(button){const id=button.dataset.externalConfirm,reference=window.prompt("Enter the bank / payment provider reference after verifying the payment:");if(!reference)return;button.disabled=true;try{const result=await request("/api/admin/external-certificates/"+encodeURIComponent(id)+"/confirm-payment",{method:"POST",body:JSON.stringify({payment_reference:reference})});window.alert(result.message);await renderDashboard();}catch(error){window.alert(error.message);button.disabled=false;}return;}
      const print=event.target.closest("[data-external-print]");if(print){const cert=items.find(x=>String(x.id)===print.dataset.externalPrint);if(cert)openCertificatePrint(cert);}
    });
    loadOptions().catch(error=>setStatus("Could not load certificate settings: "+error.message,true));
  }


  function certificateWorkspaceCards(certificates) {
    if(!certificates?.length)return '<section class="stc-dash-panel stc-certificate-workspace"><h3>My certificates</h3><p class="stc-dash-empty">Certificates issued to you will appear here.</p></section>';
    return '<section class="stc-dash-panel stc-certificate-workspace"><div class="stc-admin-panel-heading"><div><span class="stc-admin-eyebrow">YOUR STC CREDENTIALS</span><h3>My certificates</h3></div></div><div class="stc-certificate-workspace-grid">'+certificates.map(c=>'<article class="stc-certificate-workspace-card"><span class="stc-certificate-card-mark">STC</span><div><strong>'+esc(c.certificate_title||"Certificate of Completion")+'</strong><p>'+esc(c.programme||"STC programme")+'</p><small>'+esc(c.certificate_number||"")+' · '+esc(c.issued_at?new Date(c.issued_at).toLocaleDateString():"")+'</small></div>'+(c.certificate_file_url?'<a class="stc-certificate-open" href="'+esc(c.certificate_file_url)+'" target="_blank" rel="noopener">Open certificate</a>':'<button type="button" class="stc-certificate-open" data-certificate-print="'+esc(c.id)+'">View / Print</button>')+'</article>').join("")+'</div></section>';
  }
  function awardWorkspaceCards(awards) {
    if(!awards?.length)return '<section class="stc-dash-panel stc-award-workspace"><h3>My STC awards</h3><p class="stc-dash-empty">Awards and recognition issued to you by Stanley Tech Connect will appear here.</p></section>';
    return '<section class="stc-dash-panel stc-award-workspace"><div class="stc-admin-panel-heading"><div><span class="stc-admin-eyebrow">RECOGNITION & ACHIEVEMENT</span><h3>My STC awards</h3></div></div><div class="stc-certificate-workspace-grid">'+awards.map(a=>'<article class="stc-certificate-workspace-card stc-award-workspace-card"><span class="stc-certificate-card-mark">STC</span><div><strong>'+esc(a.award_title||"STC Award")+'</strong><p>'+esc(a.award_type||"Recognition")+'</p><small>'+esc(a.award_number||"")+' · '+esc(a.issued_at?new Date(a.issued_at).toLocaleDateString():"")+'</small></div><button type="button" class="stc-certificate-open" data-award-print="'+esc(a.id)+'">View / Print</button></article>').join("")+'</div></section>';
  }
  function openAwardPrint(a) {
    const win=window.open("","_blank");if(!win)return;
    const verifyUrl=window.location.origin+"/?award="+encodeURIComponent(a.award_number||"");
    const qr="https://api.qrserver.com/v1/create-qr-code/?size=150x150&margin=4&data="+encodeURIComponent(verifyUrl);
    const signature=a.signature_url?'<img src="'+esc(a.signature_url)+'" alt="Authorised signature" style="max-width:170px;max-height:58px;object-fit:contain">':'';
    win.document.write('<!doctype html><html><head><meta charset="utf-8"><title>'+esc(a.award_title||"STC Award")+'</title><style>@page{size:A4 landscape;margin:0}*{box-sizing:border-box}body{margin:0;font-family:Arial,sans-serif;color:#102b50;background:#fff}.sheet{width:297mm;height:210mm;padding:13mm;border:9px double #c59a45;position:relative;text-align:center}.inner{height:100%;border:1px solid #c59a45;padding:15mm 18mm;position:relative}.logo{width:64px;height:64px;object-fit:contain}.brand{letter-spacing:5px;font-size:13px;font-weight:bold;margin:7px 0 24px}.eyebrow{letter-spacing:6px;font-size:10px;color:#9a7738}.headline{font: bold 34px Georgia,serif;margin:16px 0 22px}.recipient{font: bold 31px Georgia,serif;margin:18px 0;color:#102b50}.description{font-size:14px;max-width:650px;margin:12px auto;line-height:1.6}.footer{position:absolute;bottom:14mm;left:18mm;right:18mm;border-top:1px solid #c59a45;padding-top:9px;display:flex;justify-content:space-between;align-items:end;font-size:10px}.qr{width:82px;height:82px}.sign{min-width:190px;text-align:left}.number{font-size:10px;letter-spacing:1px}.date{font-size:11px}</style></head><body><main class="sheet"><div class="inner"><img class="logo" src="/assets/logo.png" alt="STC logo"><div class="brand">STANLEY TECH CONNECT</div><div class="eyebrow">OFFICIAL RECOGNITION</div><div class="headline">'+esc(a.award_title||"Certificate of Recognition")+'</div><p>This award is proudly presented to</p><div class="recipient">'+esc(a.recipient_name||"Recipient")+'</div><div class="eyebrow">'+esc(a.award_type||"Achievement")+'</div><p class="description">'+esc(a.description||"In recognition of outstanding achievement and contribution.")+'</p><div class="footer"><div class="sign">'+signature+'<div><strong>'+esc(a.signer_name||"VINCENT, STANLEY AZUBUIKE")+'</strong></div><div>'+esc(a.signer_title||"Stanley Tech Connect")+'</div></div><div><div class="number">'+esc(a.award_number||"")+'</div><div class="date">Issued: '+esc(a.issued_at?new Date(a.issued_at).toLocaleDateString():"")+'</div></div><img class="qr" src="'+qr+'" alt="Scan to verify award"></div></div></main><script>window.onload=()=>setTimeout(()=>window.print(),500)</script></body></html>');
    win.document.close();
  }
  function openCertificatePrint(c) {
    const win=window.open("","_blank");if(!win)return;
    const themes={"tech-blue":["#102c54","#c5a15a"],"creative-violet":["#45246d","#d7b6ff"],"minimal-teal":["#075e63","#8dd5cf"],"growth-orange":["#9a4319","#e7b36a"],"data-indigo":["#283b83","#b7c5ff"],"classic-navy":["#132e50","#d7b76d"],"office-blue":["#1554a0","#a9c7ef"],"design-red":["#8c2732","#e7b1b5"],"canva-purple":["#5c2a8d","#c5a4ef"],"cinema-charcoal":["#252a32","#d5b778"],"code-emerald":["#145b48","#a8d8c3"],"cyber-slate":["#26384c","#8fb4ce"],"network-cyan":["#075b78","#8dd5e5"],"neon-blue":["#063b74","#45c5ff"],"python-gold":["#315a91","#f2c14e"],"javascript-yellow":["#665b08","#f5d547"],"database-blue":["#154b70","#88c7df"],"photo-rose":["#823a57","#efb6c7"],"motion-purple":["#51317d","#c5a7f0"],"hardware-graphite":["#353b44","#b9c1cb"],"classic-gold":["#665024","#d9bd78"],"project-gold":["#665024","#d9bd78"]};
    const pair=themes[c.template_key]||themes["classic-navy"],origin=window.location.origin,logoUrl=origin+"/assets/logo.png",signature=c.signature_url?'<img class="signature" src="'+esc(c.signature_url)+'" alt="Official signature">':'',verifyUrl=origin+"/?verify="+encodeURIComponent(c.certificate_number||""),qrUrl="https://api.qrserver.com/v1/create-qr-code/?size=220x220&margin=3&color=102c54&bgcolor=ffffff&data="+encodeURIComponent(verifyUrl);
    const period=(c.period_start_date||c.period_end_date)?'<div class="period-block"><span>PROGRAMME PERIOD</span><strong>'+esc(c.period_start_date?new Date(c.period_start_date+"T00:00:00").toLocaleDateString("en",{month:"long",year:"numeric"}):"")+(c.period_end_date?" — "+esc(new Date(c.period_end_date+"T00:00:00").toLocaleDateString("en",{month:"long",year:"numeric"})):"")+'</strong></div>':'';
    const body='<main class="certificate" style="--primary:'+pair[0]+';--accent:'+pair[1]+'"><div class="certificate-frame"></div><div class="certificate-main"><header class="topline"><div class="brand-lockup"><img src="'+logoUrl+'" alt="Stanley Tech Connect logo"><div><strong>STANLEY TECH CONNECT</strong><span>LEARN · CREATE · INNOVATE</span></div></div><div class="official-tag">OFFICIAL STC CREDENTIAL <i></i></div></header><section class="award-content"><span class="eyebrow">CERTIFICATE OF RECOGNITION</span><h1>'+esc(c.certificate_title||"Certificate of Completion")+'</h1><p class="presented">This certificate is proudly presented to</p><h2>'+esc(c.recipient_name||"")+'</h2><div class="gold-divider"><span></span><b>✦</b><span></span></div><p class="presented">in recognition of successfully completing</p><h3>'+esc(c.programme||"")+'</h3><p class="description">'+esc(c.description||"")+'</p>'+(c.grade?'<div class="grade-pill">ACHIEVEMENT <strong>'+esc(c.grade)+'</strong></div>':'')+period+'</section><footer class="signature-area"><div class="signatory">'+signature+'<div class="signature-line"></div><strong>'+esc(c.signer_name||"")+'</strong><span>'+esc(c.signer_title||"")+'</span><small>AUTHORISED SIGNATORY</small></div><div class="credential-note"><span>AWARDED BY</span><strong>STANLEY TECH CONNECT</strong><small>Skills. Innovation. Excellence.</small></div></footer></div><aside class="verification-panel"><div class="panel-emblem">STC</div><span class="panel-kicker">DIGITAL VERIFICATION</span><h4>Verify this<br>credential</h4><p>Scan the QR code with your phone camera to confirm this certificate on the official STC website.</p><div class="qr-wrap"><img id="stcVerifyQr" src="'+esc(qrUrl)+'" alt="Scan to verify this STC certificate"></div><span class="qr-caption">SCAN TO AUTHENTICATE</span><div class="cert-number-label">CERTIFICATE NUMBER</div><strong class="cert-number">'+esc(c.certificate_number||"")+'</strong><div class="issued-label">DATE OF ISSUE</div><strong class="issued-date">'+esc(c.issued_at?new Date(c.issued_at).toLocaleDateString("en",{day:"numeric",month:"long",year:"numeric"}):"")+'</strong><div class="panel-bottom">OFFICIAL RECORD · STC</div></aside></main>';
    win.document.write('<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+esc(c.certificate_number||"STC Certificate")+'</title><style>@page{size:A4 landscape;margin:8mm}*{box-sizing:border-box}html,body{margin:0;padding:0;background:#eef2f7;color:#182b45;font-family:Arial,Helvetica,sans-serif}.certificate{--primary:#102c54;--accent:#c5a15a;position:relative;display:grid;grid-template-columns:minmax(0,1fr) 66mm;width:100%;height:194mm;min-height:194mm;background:#fff;overflow:hidden;box-shadow:0 12px 38px rgba(15,23,42,.14);border:1px solid var(--accent)}.certificate:before{content:"";position:absolute;inset:4mm;border:1px solid var(--accent);pointer-events:none;z-index:2}.certificate-main{position:relative;padding:10mm 13mm 8mm;display:flex;flex-direction:column;justify-content:space-between;overflow:hidden}.certificate-main:after{content:"STC";position:absolute;left:50%;top:46%;transform:translate(-50%,-50%);font:900 120px Georgia,serif;letter-spacing:12px;color:var(--primary);opacity:.035;pointer-events:none}.topline{display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid #e7eaf0;padding-bottom:5mm;position:relative;z-index:1}.brand-lockup{display:flex;align-items:center;gap:10px}.brand-lockup img{width:17mm;height:17mm;object-fit:contain}.brand-lockup strong,.brand-lockup span{display:block}.brand-lockup strong{font-size:12px;letter-spacing:2.6px;color:var(--primary)}.brand-lockup span{font-size:7px;letter-spacing:2.5px;color:#718096;margin-top:4px}.official-tag{font-size:8px;letter-spacing:2px;color:var(--primary);font-weight:700}.official-tag i{display:inline-block;width:7px;height:7px;background:var(--accent);border-radius:50%;margin-left:5px}.award-content{position:relative;z-index:1;text-align:center;padding:4mm 2mm 2mm}.eyebrow{font-size:9px;font-weight:700;letter-spacing:5px;color:var(--accent)}h1{font: bold 30px Georgia,serif;color:var(--primary);margin:4mm 0 5mm}.presented{font:12px Georgia,serif;color:#66758a;margin:3mm 0}.award-content h2{font:italic bold 29px Georgia,serif;color:#142b4c;margin:3mm 0 4mm}.gold-divider{display:flex;align-items:center;justify-content:center;gap:9px;color:var(--accent);margin:3mm auto}.gold-divider span{height:1px;width:22mm;background:var(--accent)}.gold-divider b{font-size:13px}.award-content h3{font: bold 18px Arial,sans-serif;color:var(--primary);margin:3mm 0}.description{max-width:170mm;margin:4mm auto 0;font-size:9px;line-height:1.5;color:#64748b}.grade-pill{display:inline-flex;gap:7px;align-items:center;margin-top:3mm;padding:2mm 5mm;border:1px solid #e6d7b3;border-radius:30px;color:#8a6b2e;font-size:7px;letter-spacing:1.2px}.grade-pill strong{color:var(--primary)}.period-block{margin-top:3mm}.period-block span,.period-block strong{display:block}.period-block span{font-size:7px;letter-spacing:1.8px;color:#8491a3}.period-block strong{font-size:10px;color:var(--primary);margin-top:1mm}.signature-area{display:flex;justify-content:space-between;align-items:end;position:relative;z-index:1;padding-top:4mm;border-top:1px solid #e7eaf0}.signatory{width:48%;text-align:center}.signature{display:block;object-fit:contain;max-width:45mm;height:13mm;margin:0 auto -1mm}.signature-line{border-top:1px solid #8b96a5;margin:0 auto 2mm;width:70mm;max-width:100%}.signatory strong,.signatory span,.signatory small{display:block}.signatory strong{font:700 9px Arial;color:var(--primary)}.signatory span{font-size:8px;color:#66758a;margin-top:1mm}.signatory small{font-size:6px;letter-spacing:1.5px;color:#9aa4b2;margin-top:1mm}.credential-note{text-align:right}.credential-note span,.credential-note strong,.credential-note small{display:block}.credential-note span{font-size:6px;letter-spacing:1.8px;color:#9aa4b2}.credential-note strong{font-size:8px;letter-spacing:1px;color:var(--primary);margin-top:2mm}.credential-note small{font-size:7px;color:#7b8797;margin-top:1mm}.verification-panel{position:relative;background:var(--primary);color:#fff;padding:10mm 8mm 8mm;display:flex;flex-direction:column;align-items:center;text-align:center;overflow:hidden}.verification-panel:before,.verification-panel:after{content:"";position:absolute;width:70mm;height:70mm;border:1px solid rgba(255,255,255,.1);border-radius:50%;pointer-events:none}.verification-panel:before{top:-42mm;right:-35mm}.verification-panel:after{bottom:-48mm;left:-38mm}.panel-emblem{width:15mm;height:15mm;border:1px solid var(--accent);border-radius:50%;display:grid;place-items:center;font:bold 11px Georgia,serif;color:var(--accent);margin-bottom:5mm}.panel-kicker{font-size:7px;letter-spacing:2.3px;color:var(--accent)}.verification-panel h4{font: bold 19px Georgia,serif;line-height:1.1;margin:3mm 0}.verification-panel p{font-size:8px;line-height:1.5;color:#d5deeb;margin:0 0 4mm;max-width:48mm}.qr-wrap{width:39mm;height:39mm;padding:2mm;background:#fff;border-radius:2mm;display:grid;place-items:center}.qr-wrap img{width:100%;height:100%;object-fit:contain}.qr-caption{font-size:6px;letter-spacing:1.8px;color:var(--accent);margin-top:2mm}.cert-number-label,.issued-label{font-size:6px;letter-spacing:1.5px;color:#aebdd0;margin-top:5mm}.cert-number{font:700 9px Arial,sans-serif;letter-spacing:.4px;color:#fff;overflow-wrap:anywhere;margin-top:1.5mm}.issued-date{font-size:9px;color:#fff;margin-top:1.5mm}.panel-bottom{margin-top:auto;padding-top:4mm;font-size:6px;letter-spacing:1.8px;color:#aebdd0}@media print{html,body{background:#fff}.certificate{box-shadow:none;print-color-adjust:exact;-webkit-print-color-adjust:exact}}</style></head><body>'+body+'<script>window.onload=()=>{const q=document.getElementById("stcVerifyQr");const go=()=>setTimeout(()=>window.print(),250);if(q&&q.complete&&q.naturalWidth>0)go();else if(q){q.onload=go;q.onerror=()=>{q.alt="QR code could not load — check internet connection";setTimeout(()=>window.print(),1500);};setTimeout(go,3500);}else go();};<\/script></body></html>');
    win.document.close();
  }
  function simpleTable(title, rows, columns) {
    const body = (rows || []).slice(0,6).map(row => '<tr>'+columns.map(key=>'<td>'+esc(row[key] ?? "—")+'</td>').join("")+'</tr>').join("");
    return '<section class="stc-dash-panel"><h3>'+esc(title)+'</h3>'+(body ? '<div class="stc-table-wrap"><table><tbody>'+body+'</tbody></table></div>' : '<p class="stc-dash-empty">Nothing to display yet.</p>')+'</section>';
  }
  async function renderDashboard() {
    showAccount('<div class="stc-dashboard-loading">Loading your secure STC workspace…</div>');
    try {
      const me = await request("/api/auth/me");
      const role = me.role || "client";
      const name = me.profile?.full_name || me.user?.email || "STC member";
      let workspaceCertificates=[],workspaceAwards=[];
      const requestedResource = location.hash.split("/")[2] || "";
      let allowedResources = role === "super_admin" ? Object.keys(resourceNames) : (staffResources[role] || []);
      if (role !== "super_admin" && role !== "student" && role !== "client") {
        try { const ownPermissions=await request("/api/staff/my-permissions"); allowedResources=ownPermissions.resources||[]; if(ownPermissions.role_label)roleNames[role]=ownPermissions.role_label; } catch {}
      }
      if (requestedResource && allowedResources.includes(requestedResource)) {
        const result = await request("/api/admin/"+encodeURIComponent(requestedResource));
        const items = result.items || result.students || [];
        const certificateCounts=result.counts||null;
        const keys = requestedResource==="awards"?["award_number","recipient_name","award_title","award_type","issued_at","status"]:requestedResource==="certificates"?["certificate_number","recipient_name","recipient_email","recipient_organisation","certificate_title","programme","certificate_type","payment_amount","payment_currency","payment_status","status"]:requestedResource==="clients"?["full_name","email","company","phone","project_count","invoice_count"]:requestedResource==="staff"?["full_name","phone","department","role","is_active","user_id"]:requestedResource==="profiles"?["full_name","email","account_type","phone","institution","department","student_number","profile_complete","email_verified","staff_role","created_at"]:requestedResource==="students"?["full_name","email","student_number","institution","department","study_level","training_count"]:requestedResource==="enrollments"?["student_name","email","course_name","mode","start_date","status","created_at"]:requestedResource==="media"?["title","category","media_type","is_featured","is_published","created_at","preview"]:Object.keys(items[0] || {}).filter(k=>!["raw","content"].includes(k));
        const heading = resourceNames[requestedResource] || requestedResource;
        const profileColumnLabels={full_name:"Full name",email:"Email address",account_type:"Account category",phone:"Phone",institution:"Institution / Company",department:"Department",student_number:"Student number"};
        const columns = keys.slice(0,requestedResource==="profiles"?8:7).map(key=>'<th>'+esc(requestedResource==="profiles"?(profileColumnLabels[key]||key):requestedResource==="media"?(key==="preview"?"Preview":key.replaceAll("_"," ")):key.replaceAll("_"," "))+'</th>').join("");
        const profileFilters=requestedResource==="profiles"?'<select id="stcProfileTypeFilter" aria-label="Filter by account type"><option value="">All account types</option><option value="student">Students</option><option value="client">Clients</option><option value="admin">Administrators</option><option value="unclassified">Unclassified</option></select><select id="stcProfileCompletionFilter" aria-label="Filter by profile completion"><option value="">All profile states</option><option value="complete">Profile complete</option><option value="incomplete">Profile incomplete</option></select><select id="stcProfileStatusFilter" aria-label="Filter by access status"><option value="">All access statuses</option><option value="active">Active</option><option value="suspended">Suspended</option><option value="locked">Locked</option></select>':"";
        const studentFilters=requestedResource==="students"?[["stcStudentInstitutionFilter","All institutions","institution"],["stcStudentDepartmentFilter","All departments","department"],["stcStudentLevelFilter","All study levels","study_level"]].map(([id,label,key])=>'<select id="'+id+'" aria-label="'+label+'"><option value="">'+label+'</option>'+[...new Set(items.map(x=>x[key]).filter(Boolean))].sort().map(v=>'<option value="'+esc(v)+'">'+esc(v)+'</option>').join("")+'</select>').join(""):"";
        const profileActivity=requestedResource==="profiles"?'<section class="stc-profile-activity stc-dash-panel"><div class="stc-admin-panel-heading"><div><h3>Profile management history</h3><p>Recent profile creation, edits and deletions.</p></div></div><div id="stcProfileActivity"><p class="stc-dash-empty">Loading profile activity…</p></div></section>':"";
        const profileSummary=requestedResource==="profiles"?'<section class="stc-profile-summary">'+metric("Total accounts",items.length)+metric("Administrators",items.filter(x=>x.staff_role||x.email?.toLowerCase()==="stanleytechconnect@gmail.com").length)+metric("Students",items.filter(x=>x.account_type==="student").length)+metric("Clients",items.filter(x=>x.account_type==="client").length)+'</section>':"";
        const studentSummary=requestedResource==="students"?'<section class="stc-profile-summary">'+metric("Total students",items.length)+metric("Active enrolments",items.reduce((n,x)=>n+(x.training_count||0),0))+metric("Institutions",new Set(items.map(x=>x.institution).filter(Boolean)).size)+metric("Departments",new Set(items.map(x=>x.department).filter(Boolean)).size)+'</section>':"";
        const clientSummary=requestedResource==="clients"?'<section class="stc-profile-summary">'+metric("Total clients",items.length)+metric("With projects",items.filter(x=>(x.project_count||0)>0).length)+metric("Outstanding invoices",items.filter(x=>(x.open_invoice_count||0)>0).length)+metric("New this month",items.filter(x=>x.created_at&&new Date(x.created_at).getMonth()===new Date().getMonth()&&new Date(x.created_at).getFullYear()===new Date().getFullYear()).length)+'</section>':"";
        const studentActivity=requestedResource==="students"?'<section class="stc-profile-activity stc-dash-panel"><div class="stc-admin-panel-heading"><div><h3>Student management history</h3><p>Recent student record additions, updates and removals.</p></div></div><div id="stcStudentActivity"><p class="stc-dash-empty">Loading student activity…</p></div></section>':"";

        const enrollmentSummary=requestedResource==="enrollments"?'<section class="stc-profile-summary">'+metric("Total enrolments",items.length)+metric("Pending",items.filter(x=>x.status==="pending").length)+metric("In progress",items.filter(x=>["in_progress","approved"].includes(x.status)).length)+metric("Completed",items.filter(x=>x.status==="completed").length)+'</section>':"";
        const awardSummary=requestedResource==="awards"?'<section class="stc-profile-summary stc-award-summary">'+metric("Total awards",items.length)+metric("Issued",items.filter(x=>x.status==="issued").length)+metric("Draft",items.filter(x=>x.status==="draft").length)+metric("Revoked",items.filter(x=>x.status==="revoked").length)+'</section>':"";
        const certificateSummary=requestedResource==="certificates"?'<section class="stc-profile-summary stc-certificate-summary">'+metric("Total certificates",certificateCounts?.total??items.length)+metric("Issued",certificateCounts?.issued??items.filter(x=>x.status==="issued").length)+metric("Draft",certificateCounts?.draft??items.filter(x=>x.status==="draft").length)+metric("Revoked",certificateCounts?.revoked??items.filter(x=>x.status==="revoked").length)+'</section>':"";
        const serviceSummary=requestedResource==="services"?'<section class="stc-profile-summary stc-service-summary">'+metric("Total services",items.length)+metric("Published",items.filter(x=>x.active===true).length)+metric("Hidden",items.filter(x=>x.active===false).length)+metric("Display slots",new Set(items.map(x=>x.sort_order)).size)+'</section>':"";
        const postsSummary=requestedResource==="posts"?'<section class="stc-profile-summary stc-posts-summary">'+metric("Total posts",items.length)+metric("Published",items.filter(x=>x.status==="published").length)+metric("Drafts",items.filter(x=>x.status==="draft").length)+metric("Archived",items.filter(x=>x.status==="archived").length)+'</section>':"";
        const portfolioSummary=requestedResource==="portfolio"?'<section class="stc-profile-summary stc-portfolio-summary">'+metric("Portfolio projects",items.length)+metric("Featured projects",items.filter(x=>x.featured===true).length)+metric("Categories",new Set(items.map(x=>String(x.category||"").trim()).filter(Boolean)).size)+metric("With project links",items.filter(x=>Boolean(x.url)).length)+'</section>':"";
        const mediaSummary=requestedResource==="media"?'<section class="stc-profile-summary stc-media-summary">'+metric("Total media",items.length)+metric("Published",items.filter(x=>x.is_published===true).length)+metric("Hidden",items.filter(x=>x.is_published===false).length)+metric("Featured",items.filter(x=>x.is_featured===true).length)+'</section>':"";
        const mediaUpload=requestedResource==="media"?'<section class="stc-dash-panel stc-media-upload-panel"><div class="stc-admin-panel-heading"><div><span class="stc-admin-eyebrow">MEDIA LIBRARY</span><h3>Upload an image</h3><p>Add project photos, training images, graduate highlights and other STC website visuals. JPG, PNG, WEBP or GIF up to 8 MB.</p></div></div><form id="stcMediaUploadForm" class="stc-media-upload-form"><div class="stc-media-upload-fields"><label class="stc-field">Media title<input name="title" required maxlength="160" placeholder="e.g. STC Web Development Training"></label><label class="stc-field">Category<input name="category" required maxlength="100" value="STC" placeholder="e.g. Training, Portfolio, Graduates"></label><label class="stc-field stc-media-description-field">Description<textarea name="description" rows="3" maxlength="1200" placeholder="Describe this image and where it should be used"></textarea></label><label class="stc-field">Choose image<input id="stcMediaUploadFile" name="file" type="file" accept="image/jpeg,image/png,image/webp,image/gif" required></label></div><div id="stcMediaUploadPreview" class="stc-media-upload-preview"><span>Image preview will appear here</span></div><div class="stc-media-upload-options"><label><input type="checkbox" name="is_featured"> Mark as featured</label><label><input type="checkbox" name="is_published" checked> Publish on website</label></div><div class="stc-media-upload-actions"><button type="submit" class="stc-auth-submit">Upload to media library</button><span id="stcMediaUploadStatus" class="stc-account-status" aria-live="polite"></span></div></form></section>':"";
        const certificateSettings=requestedResource==="certificates"&&role==="super_admin"?'<section class="stc-dash-panel stc-certificate-settings"><div class="stc-admin-panel-heading"><div><span class="stc-admin-eyebrow">YOUR OFFICIAL SIGNATURE</span><h3>Sign certificates electronically</h3><p>Your name and title are prefilled. Draw or upload once and it saves automatically; it stays on every new STC-designed certificate until you replace it.</p></div></div><form id="stcCertificateSignatureForm" class="stc-certificate-signature-form"><label class="stc-field">Your name<input name="signer_name" required maxlength="120" placeholder="Vincent Stanley Azubuike"></label><label class="stc-field">Official title<input name="signer_title" required maxlength="120" placeholder="Founder & Chief Executive Officer"></label><div class="stc-signature-pad-wrap"><div class="stc-signature-pad-heading"><strong>Draw your signature</strong><span>Use your mouse or finger</span></div><canvas id="stcCertificateSignatureCanvas" width="900" height="220" aria-label="Draw your electronic signature"></canvas><div class="stc-signature-pad-actions"><button type="button" id="stcCertificateSignatureClear" class="stc-admin-edit-cancel">Clear signature</button><span>Or upload a transparent PNG signature below</span></div></div><label class="stc-field">Optional PNG signature upload<input type="file" name="signature_file" id="stcCertificateSignatureFile" accept="image/png"></label><div id="stcCertificateSignaturePreview" class="stc-certificate-signature-preview">Draw your signature above or choose a PNG file.</div><div class="stc-certificate-signature-actions"><button type="submit" class="stc-auth-submit">Save / replace signature</button><span id="stcCertificateSignatureStatus" class="stc-account-status" aria-live="polite"></span></div></form></section>':"";
        const certificateUploads=requestedResource==="certificates"?'<section class="stc-dash-panel stc-certificate-uploads"><div class="stc-admin-panel-heading"><div><span class="stc-admin-eyebrow">PRIVATE STORAGE</span><h3>Certificate uploads folder</h3><p>Uploaded certificate files are stored privately under certificates/uploads/ in STC storage.</p></div><strong>'+items.filter(x=>x.certificate_file_name).length+' files</strong></div><div class="stc-certificate-upload-list">'+(items.filter(x=>x.certificate_file_name).map(x=>'<div><span class="stc-certificate-file-icon">PDF</span><span><strong>'+esc(x.certificate_file_name)+'</strong><small>'+esc(x.recipient_name||"Recipient")+' · '+esc(x.certificate_number||"")+'</small></span>'+(x.certificate_file_url?'<a href="'+esc(x.certificate_file_url)+'" target="_blank" rel="noopener">Open file</a>':'<small>File link unavailable</small>')+'</div>').join("")||'<p class="stc-dash-empty">No uploaded certificates yet. Files uploaded during issuance will appear here.</p>')+'</div></section>':"";
        const enquirySummary=requestedResource==="enquiries"?'<section class="stc-profile-summary">'+metric("Total enquiries",items.length)+metric("New",items.filter(x=>x.status==="new").length)+metric("In review",items.filter(x=>x.status==="in_review").length)+metric("Contacted",items.filter(x=>x.status==="contacted").length)+metric("Qualified",items.filter(x=>x.status==="qualified").length)+metric("Converted",items.filter(x=>x.status==="converted").length)+'</section>':"";
        const ticketSummary=requestedResource==="tickets"&&result.summary?'<section class="stc-profile-summary">'+metric("All tickets",result.summary.total)+metric("Open",result.summary.open)+metric("In progress",result.summary.in_progress)+metric("Waiting",result.summary.waiting)+metric("Resolved",result.summary.resolved)+metric("High / urgent",result.summary.urgent_high)+'</section>':"";
        const paymentSummary=requestedResource==="payments"&&result.summary?'<section class="stc-profile-summary">'+metric("Total transactions",result.summary.total)+metric("Awaiting verification",result.summary.awaiting_verification)+metric("Successful payments",result.summary.successful)+metric("Confirmed NGN",new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN",maximumFractionDigits:0}).format(Number(result.summary.confirmed_ngn)||0))+metric("Awaiting NGN",new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN",maximumFractionDigits:0}).format(Number(result.summary.awaiting_amount_ngn)||0))+metric("Average successful",new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN",maximumFractionDigits:0}).format(Number(result.summary.average_successful_ngn)||0))+metric("Failed",result.summary.failed)+'</section>':"";
        const paymentAnalytics=requestedResource==="payments"?'<section class="stc-payment-analytics"><div class="stc-dash-panel"><div class="stc-admin-panel-heading"><div><h3>Collection performance</h3><p>Confirmed NGN payments over the last six calendar months.</p></div><button type="button" class="stc-admin-edit-button" id="stcPaymentExport">Export CSV</button></div><div class="stc-payment-month-bars">'+((result.monthly||[]).map(row=>{const max=Math.max(1,...(result.monthly||[]).map(x=>Number(x.confirmed_ngn)||0));return '<div class="stc-payment-month"><div><strong>'+esc(row.month)+'</strong><span>'+new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN",maximumFractionDigits:0}).format(Number(row.confirmed_ngn)||0)+'</span></div><div class="stc-payment-bar-track"><i style="width:'+Math.round((Number(row.confirmed_ngn)||0)/max*100)+'%"></i></div><small>'+esc(row.transactions)+' transactions</small></div>';}).join("")||'<p class="stc-dash-empty">No payment activity in the reporting period.</p>')+'</div></div><div class="stc-dash-panel"><div class="stc-admin-panel-heading"><div><h3>Payment channels</h3><p>Transaction volume and confirmed amounts by method and currency.</p></div></div><div class="stc-payment-method-list">'+((result.methods||[]).map(row=>'<div><span><strong>'+esc(String(row.method||"Unknown").replaceAll("_"," "))+'</strong><small>'+esc(row.currency||"")+' · '+esc(row.transactions)+' transactions · '+esc(row.awaiting_count)+' awaiting</small></span><b>'+new Intl.NumberFormat("en-NG",{style:"currency",currency:row.currency||"NGN",maximumFractionDigits:0}).format(Number(row.confirmed_amount)||0)+'</b></div>').join("")||'<p class="stc-dash-empty">No channel data available.</p>')+'</div></div></section><section class="stc-dash-panel stc-payment-receivables"><div class="stc-admin-panel-heading"><div><h3>Outstanding invoice balances</h3><p>Invoices with an unpaid balance, including partially paid invoices.</p></div><span class="stc-dash-role">'+(result.receivables||[]).length+' shown</span></div><div class="stc-table-wrap"><table><thead><tr><th>Invoice</th><th>Client</th><th>Invoice total</th><th>Paid</th><th>Balance due</th><th>Due date</th><th>Status</th></tr></thead><tbody>'+((result.receivables||[]).map(row=>'<tr><td>'+esc(row.reference||"—")+'</td><td>'+esc(row.client_name||"—")+'</td><td>'+esc(row.currency||"NGN")+' '+Number(row.amount||0).toLocaleString("en-NG")+'</td><td>'+Number(row.total_paid||0).toLocaleString("en-NG")+'</td><td><strong>'+esc(row.currency||"NGN")+' '+Number(row.balance_due||0).toLocaleString("en-NG")+'</strong></td><td>'+esc(row.due_date||"—")+'</td><td>'+esc(row.status||"pending")+'</td></tr>').join("")||'<tr><td colspan="7" class="stc-dash-empty">No outstanding invoice balances.</td></tr>')+'</tbody></table></div></section></section>':'';
        const paymentSettings=requestedResource==="payments"?'<section class="stc-dash-panel stc-payment-settings-panel"><div class="stc-admin-panel-heading"><div><h3>Bank transfer details</h3><p>These details are displayed to clients when they submit a bank transfer.</p></div><span class="stc-dash-role">Finance settings</span></div><form id="stcPaymentSettingsForm" class="stc-admin-edit-form"><label class="stc-field">Bank name<input name="bank_name" maxlength="100" required></label><label class="stc-field">Account name<input name="account_name" maxlength="120" required></label><label class="stc-field">Account number<input name="account_number" inputmode="numeric" maxlength="10" pattern="[0-9]{10}" required></label><label class="stc-field">Transfer instructions<textarea name="transfer_instructions" rows="3" maxlength="800"></textarea></label><div class="stc-admin-edit-actions"><button type="submit" class="stc-auth-submit">Save bank details</button></div><p id="stcPaymentSettingsStatus" class="stc-account-status" aria-live="polite"></p></form></section>':"";
        const resourceTable = ticketSummary+paymentSummary+paymentAnalytics+paymentSettings+enquirySummary+profileSummary+studentSummary+clientSummary+enrollmentSummary+awardSummary+certificateSummary+serviceSummary+postsSummary+portfolioSummary+mediaSummary+mediaUpload+certificateSettings+certificateUploads+'<section class="stc-dash-panel stc-dash-resource-table"><div class="stc-dash-table-head"><h3>'+esc(heading)+'</h3><span>'+items.length+' records loaded'+(requestedResource==="profiles"||requestedResource==="students"||requestedResource==="certificates"?' (maximum 500)':' (maximum 100)')+'</span>'+(requestedResource==="profiles"||requestedResource==="students"||requestedResource==="enrollments"?'<button type="button" id="stcProfileExport" class="stc-admin-edit-button">Export CSV</button>':'')+(requestedResource==="certificates"&&role==="super_admin"?'<button type="button" id="stcExternalCertificateButton" class="stc-admin-edit-button">External certificate</button>':'')+(requestedResource==="awards"&&role==="super_admin"?'<button type="button" id="stcIssueAwardButton" class="stc-admin-edit-button">Issue an award</button>':'')+((adminCreateFields[requestedResource]||(requestedResource==="certificates"&&role==="super_admin"))?'<button type="button" id="stcAdminCreateButton" class="stc-admin-edit-button">'+ (requestedResource==="profiles"?"Add / Complete User Profile":requestedResource==="clients"?"Add Client":requestedResource==="enrollments"?"Add Enrolment":requestedResource==="enquiries"?"Add enquiry":requestedResource==="certificates"?"Issue Certificate":requestedResource==="posts"?"Create post":requestedResource==="portfolio"?"Add portfolio project":"Add record") + '</button>':'')+'</div><div class="stc-admin-resource-tools"><input id="stcResourceSearch" type="search" placeholder="'+(requestedResource==="profiles"?'Search name, email, phone or student number…':'Search records…')+'" aria-label="Search records">'+(requestedResource==="payments"?'<select id="stcPaymentMethodFilter" aria-label="Filter payments by method"><option value="">All methods</option><option value="paystack">Paystack</option><option value="bank_transfer">Bank transfer</option></select><select id="stcPaymentStatusFilter" aria-label="Filter payments by status"><option value="">All payment statuses</option><option value="pending_verification">Awaiting verification</option><option value="success">Successful</option><option value="pending">Pending</option><option value="rejected">Rejected</option><option value="failed">Failed</option></select>':'')+(requestedResource==="services"?'<select id="stcServiceStatusFilter" aria-label="Filter services by visibility"><option value="">All visibility</option><option value="active">Published</option><option value="inactive">Hidden</option></select>':'')+(requestedResource==="posts"?'<select id="stcPostsStatusFilter" aria-label="Filter posts by status"><option value="">All post statuses</option><option value="published">Published</option><option value="draft">Draft</option><option value="archived">Archived</option></select>':'')+(requestedResource==="portfolio"?'<select id="stcPortfolioFeatureFilter" aria-label="Filter portfolio projects"><option value="">All projects</option><option value="featured">Featured</option><option value="standard">Standard</option></select>':'')+profileFilters+studentFilters+(requestedResource==="staff"?'<select id="stcStaffRoleFilter" aria-label="Filter by staff role"><option value="">All roles</option><option value="manager">Operations Manager</option><option value="project_manager">Project Manager</option><option value="finance">Finance Officer</option><option value="support">Customer Support</option><option value="content_editor">Content Editor</option></select><select id="stcStaffStatusFilter" aria-label="Filter by account status"><option value="">All statuses</option><option value="active">Active</option><option value="inactive">Suspended</option></select>':'')+'<span id="stcResourcePage">0 records</span></div><div class="stc-table-wrap"><table><thead><tr>'+columns+'<th>Actions</th>'+'</tr></thead><tbody id="stcResourceRows"></tbody></table></div><div class="stc-admin-pagination"><button type="button" id="stcResourcePrev" disabled>Previous</button><button type="button" id="stcResourceNext" disabled>Next</button></div></section><div id="stcAdminEditModal" class="stc-admin-edit-modal hidden" role="dialog" aria-modal="true" aria-label="Edit record"></div><div id="stcAdminCreateModal" class="stc-admin-edit-modal hidden" role="dialog" aria-modal="true" aria-label="Create record"></div><div id="stcProfileViewModal" class="stc-admin-edit-modal hidden" role="dialog" aria-modal="true" aria-label="Profile details"></div>';
        let staffAssignment = "";
        if (requestedResource === "staff" && role === "super_admin") {
          staffAssignment = '<section class="stc-staff-summary">'+metric("Total staff",items.length)+metric("Active staff",items.filter(x=>x.is_active===true).length)+metric("Suspended staff",items.filter(x=>x.is_active===false).length)+metric("Assigned roles",new Set(items.map(x=>x.role)).size)+'</section><section class="stc-staff-permissions"><div class="stc-admin-panel-heading"><div><h3>Staff role and permission centre</h3><p>Create roles and configure module-by-module Create, Read, Update and Delete access.</p></div></div><div id="stcStaffPermissions" class="stc-staff-permissions-content"><p>Loading permissions…</p></div></section><section class="stc-staff-activity"><div class="stc-admin-panel-heading"><div><h3>Staff administration history</h3><p>Recent role assignments, role changes and suspensions.</p></div></div><div id="stcStaffActivity" class="stc-staff-activity-content"><p>Loading staff activity…</p></div></section><form id="stcAssignStaffForm" class="stc-staff-assignment"><h3>Assign staff responsibilities</h3><p>Search for an existing STC account by name or email, select the correct person, and assign the role they need. Assigning a role activates that staff account.</p><label>Find STC account<input id="stcStaffAccountSearch" type="search" placeholder="Search by name or email address" autocomplete="off" required aria-describedby="stcStaffAccountHelp"><input name="user_id" id="stcStaffSelectedUserId" type="hidden" required><span id="stcStaffAccountHelp" class="stc-staff-account-help">Type at least 2 characters, then select the correct account.</span><div id="stcStaffAccountResults" class="stc-staff-account-results" role="listbox" aria-label="Matching STC accounts"></div><span id="stcStaffAccountSelected" class="stc-staff-account-selected" aria-live="polite"></span></label><label>Staff role<select name="role" id="stcStaffRoleSelect" required><option value="">Loading roles…</option></select></label><button class="stc-auth-submit" type="submit">Assign staff role</button><p id="stcAssignStaffStatus" class="stc-account-status" aria-live="polite"></p></form>';
        }
        showAccount('<div class="stc-dashboard"><header class="stc-dash-top"><a class="stc-auth-brand" href="#home"><img src="/assets/logo.png" alt="STC"><span>STANLEY TECH CONNECT</span></a><div class="stc-dash-top-actions"><span>'+esc(roleNames[role]||role)+'</span>'+(role==="student"?'<a class="stc-student-profile-top-link" href="#dashboard/student">Overview</a><a class="stc-student-profile-top-link" href="#dashboard/student/training">My training</a><a class="stc-student-profile-top-link" href="#dashboard/student/learning">My learning</a><a class="stc-student-profile-top-link" href="#dashboard/student/siwes">SIWES / IT</a><a class="stc-student-profile-top-link" href="#dashboard/student/certificates">Certificates</a><a class="stc-student-profile-top-link" href="#dashboard/student/awards">Awards & recognition</a><a class="stc-student-profile-top-link" href="#dashboard/student/payments">Payments</a><a class="stc-student-profile-top-link" href="#dashboard/student/profile">My profile</a>':"")+(role==="super_admin"?'<button id="stcAdminProfileButton" class="stc-admin-profile-trigger" type="button"><span class="stc-admin-profile-mini">A</span><span>My profile</span></button>':"")+'<button id="stcLogout" type="button">Sign out</button></div></header>'+"<div id=\"stcAdminProfileModal\" class=\"stc-own-profile-modal hidden\" role=\"dialog\" aria-modal=\"true\" aria-labelledby=\"stcOwnProfileTitle\"><section class=\"stc-own-profile-dialog\"><header><div><span class=\"stc-auth-kicker\">ACCOUNT SETTINGS</span><h2 id=\"stcOwnProfileTitle\">My administrator profile</h2></div><button type=\"button\" id=\"stcOwnProfileDismiss\" class=\"stc-own-profile-x\" aria-label=\"Close\">×</button></header><div id=\"stcAdminProfileBody\"><p class=\"stc-dash-empty\">Loading…</p></div></section></div>"+adminLayoutStart(role,requestedResource)+'<main class="stc-dash-main"><a class="stc-dash-back" href="#dashboard/'+(role==="super_admin"?"admin":"staff")+'">← Back to dashboard</a><div class="stc-dash-welcome"><div><span class="stc-auth-kicker">WORKSPACE MODULE</span><h2>'+esc(heading)+'</h2><p>Records available to your assigned role.</p></div><span class="stc-dash-role">'+esc(roleNames[role]||role)+'</span></div>'+staffAssignment+resourceTable+profileActivity+studentActivity+'</main>'+adminLayoutEnd(role)+'</div>');
        if(role==="super_admin") { bindAdminDashboard(); bindSuperAdminProfile(); }

      if(role==="student" && requestedResource==="training"){
        const courseSelect=$("#stcStudentCourseChoice");
        document.querySelectorAll("[data-student-course]").forEach(button=>button.addEventListener("click",()=>{
          if(courseSelect){courseSelect.value=button.dataset.studentCourse;courseSelect.focus();$("#stcStudentEnrollmentForm")?.scrollIntoView({behavior:"smooth",block:"center"});}
        }));
        $("#stcStudentEnrollmentForm")?.addEventListener("submit",async event=>{
          event.preventDefault();
          const form=event.currentTarget,submit=$('button[type="submit"]',form),status=$("#stcStudentEnrollmentStatus");
          if(submit)submit.disabled=true;
          if(status){status.textContent="Submitting your application…";status.classList.remove("is-error","is-success");}
          try{
            const payload=Object.fromEntries(new FormData(form).entries());
            const result=await request("/api/student/enrollments",{method:"POST",body:JSON.stringify(payload)});
            if(status){status.textContent=result.message||"Application submitted successfully.";status.classList.add("is-success");}
            await renderDashboard();
          }catch(error){
            if(status){status.textContent=error.message;status.classList.add("is-error");}
            if(submit)submit.disabled=false;
          }
        });
      }
      if(role==="student" && requestedResource==="payments"){
        document.querySelectorAll("[data-student-paystack]").forEach(button=>button.addEventListener("click",async()=>{
          button.disabled=true;const original=button.textContent;button.textContent="Connecting to Paystack…";
          try{const result=await request("/api/student/invoices/"+encodeURIComponent(button.dataset.studentPaystack)+"/pay",{method:"POST",body:"{}"});if(!result.authorization_url)throw new Error("Paystack did not return a payment link.");window.location.assign(result.authorization_url);}
          catch(error){window.alert(error.message);button.disabled=false;button.textContent=original;}
        }));
        document.querySelectorAll("[data-student-bank-toggle]").forEach(toggle=>toggle.addEventListener("click",()=>{const form=$("#student-bank-transfer-"+toggle.dataset.studentBankToggle);if(form)form.hidden=!form.hidden;}));
        document.querySelectorAll("[data-student-bank-form]").forEach(form=>form.addEventListener("submit",async event=>{
          event.preventDefault();const button=form.querySelector('button[type="submit"]'),status=form.querySelector("[data-student-bank-status]"),file=form.querySelector('input[name="receipt"]')?.files?.[0];
          if(!file)return;if(file.size>5*1024*1024){status.textContent="Receipt must be 5 MB or smaller.";status.classList.add("is-error");return;}
          button.disabled=true;status.textContent="Uploading receipt…";status.classList.remove("is-error","is-success");
          try{const reader=new FileReader();reader.onload=async()=>{try{const payload=Object.fromEntries(new FormData(form).entries());payload.amount=Number(payload.amount);payload.transaction_reference=String(payload.transaction_reference||"");payload.receipt_base64=String(reader.result||"");payload.filename=file.name;payload.content_type=file.type;delete payload.receipt;const result=await request("/api/student/invoices/"+encodeURIComponent(form.dataset.studentBankForm)+"/bank-transfer",{method:"POST",body:JSON.stringify(payload)});status.textContent=result.message||"Receipt submitted.";status.classList.add("is-success");await renderDashboard();}catch(error){status.textContent=error.message;status.classList.add("is-error");button.disabled=false;}};reader.onerror=()=>{status.textContent="Could not read the receipt file.";status.classList.add("is-error");button.disabled=false;};reader.readAsDataURL(file);}catch(error){status.textContent=error.message;status.classList.add("is-error");button.disabled=false;}
        }));
      }
      if(role==="student" && requestedResource==="profile"){
        bindForm("stcStudentProfileForm",async formData=>{
          const result=await request("/api/student/profile",{method:"PATCH",body:JSON.stringify(Object.fromEntries(formData.entries()))});
          setStatus("stcStudentProfileFormStatus",result.message||"Profile updated.");
        });
        $("#stcStudentAvatar")?.addEventListener("change",event=>{
          const file=event.target.files?.[0];if(!file)return;
          if(file.size>2*1024*1024){setStatus("stcStudentProfileFormStatus","Image must be no larger than 2 MB.",true);return;}
          const reader=new FileReader();
          reader.onload=async()=>{try{const encoded=String(reader.result||"").split(",")[1]||"";const result=await request("/api/student/profile/avatar",{method:"POST",body:JSON.stringify({mimeType:file.type,data:encoded})});setStatus("stcStudentProfileFormStatus",result.message||"Photo updated.");await renderDashboard();}catch(error){setStatus("stcStudentProfileFormStatus",error.message,true);}};
          reader.readAsDataURL(file);
        });
      }
      $("#stcLogout")?.addEventListener("click",()=>{clearSession();location.hash="#account/login";});
        bindAdminResource(items,requestedResource);
        bindAdminCreate(requestedResource);
        if(requestedResource==="media")bindAdminMediaUpload();

        if(requestedResource==="tickets"){
          const ticketBody=$("#stcResourceRows",root());
          ticketBody?.addEventListener("click",async event=>{
            const open=event.target.closest("[data-ticket-view-id]");if(!open)return;
            const ticket=items.find(x=>String(x.id)===open.dataset.ticketViewId);if(!ticket)return;
            const modal=document.createElement("div");modal.className="stc-admin-edit-modal";
            modal.innerHTML='<div class="stc-admin-edit-card"><div class="stc-admin-panel-heading"><div><h3>'+esc(ticket.subject||"Support ticket")+'</h3><p>'+esc(ticket.client_name||"Client")+' · '+esc(ticket.client_email||"")+'</p></div><button type="button" id="stcTicketClose">×</button></div><label>Status<select id="stcTicketStatus"><option value="open">Open</option><option value="in_progress">In progress</option><option value="waiting">Waiting</option><option value="resolved">Resolved</option><option value="closed">Closed</option></select></label><label>Priority<select id="stcTicketPriority"><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></select></label><label>Category<select id="stcTicketCategory"><option value="general">General</option><option value="technical">Technical</option><option value="website">Website</option><option value="training">Training</option><option value="billing">Billing</option><option value="project">Project</option><option value="account">Account</option><option value="other">Other</option></select></label><label>Assign to staff<select id="stcTicketAssignee"><option value="">Unassigned</option></select></label><button type="button" class="stc-auth-submit" id="stcTicketSave">Save ticket details</button><p id="stcTicketSaveStatus" class="stc-account-status"></p><h4>Conversation history</h4><div id="stcTicketMessages">Loading…</div><form id="stcTicketReplyForm"><label>Reply / internal note<textarea name="message" rows="4" maxlength="4000" required></textarea></label><label><input type="checkbox" name="is_internal" value="true"> Internal staff note (hidden from client)</label><button type="submit" class="stc-auth-submit">Send response</button><p id="stcTicketReplyStatus" class="stc-account-status"></p></form></div>';
            root().appendChild(modal);const close=()=>modal.remove();$("#stcTicketClose",modal).onclick=close;
            $("#stcTicketStatus",modal).value=ticket.status||"open";$("#stcTicketPriority",modal).value=ticket.priority||"normal";$("#stcTicketCategory",modal).value=ticket.category||"general";
            const assignee=$("#stcTicketAssignee",modal),messages=$("#stcTicketMessages",modal);
            const loadMessages=async()=>{const data=await request("/api/admin/tickets/"+encodeURIComponent(ticket.id)+"/messages");messages.innerHTML=(data.messages||[]).map(m=>'<article><strong>'+esc(m.sender_name||"STC user")+'</strong> '+(m.is_internal?'<em>Internal note</em>':'')+'<small>'+esc(m.created_at?new Date(m.created_at).toLocaleString():"")+'</small><p>'+esc(m.message)+'</p></article>').join("")||'<p>No replies yet.</p>';};
            try{const staff=await request("/api/admin/staff");assignee.innerHTML='<option value="">Unassigned</option>'+(staff.items||[]).filter(x=>x.is_active).map(x=>'<option value="'+esc(x.user_id)+'">'+esc(x.full_name||x.email||"Staff")+'</option>').join("");assignee.value=ticket.assigned_to||"";await loadMessages();}catch(error){messages.textContent=error.message;}
            $("#stcTicketSave",modal).onclick=async()=>{const status=$("#stcTicketSaveStatus",modal);try{await request("/api/admin/tickets/"+encodeURIComponent(ticket.id),{method:"PATCH",body:JSON.stringify({status:$("#stcTicketStatus",modal).value,priority:$("#stcTicketPriority",modal).value,category:$("#stcTicketCategory",modal).value,assigned_to:assignee.value||null})});status.textContent="Ticket updated.";await renderDashboard();}catch(error){status.textContent=error.message;}};
            $("#stcTicketReplyForm",modal).onsubmit=async e=>{e.preventDefault();const form=e.currentTarget,status=$("#stcTicketReplyStatus",modal),payload=Object.fromEntries(new FormData(form));payload.is_internal=Boolean(payload.is_internal);try{const result=await request("/api/admin/tickets/"+encodeURIComponent(ticket.id)+"/messages",{method:"POST",body:JSON.stringify(payload)});status.textContent=result.message||"Response saved.";form.reset();await loadMessages();await renderDashboard();}catch(error){status.textContent=error.message;}};
          });
        }
        if(requestedResource==="payments"){
          const paymentBody=$("#stcResourceRows",root());
          root()?.addEventListener("click",async event=>{
            const detail=event.target.closest("[data-payment-detail-id]");
            if(detail){
              const item=items.find(x=>String(x.id)===detail.dataset.paymentDetailId);if(!item)return;
              const modal=document.createElement("div");modal.className="stc-admin-edit-modal";
              const money=new Intl.NumberFormat("en-NG",{style:"currency",currency:item.currency||"NGN"}).format(Number(item.amount)||0);
              const pairs=[["Client",item.client_name],["Email",item.client_email],["Invoice",item.invoice_reference],["Amount",money],["Method",item.method],["Status",item.status],["Transaction reference",item.transaction_reference],["Gateway reference",item.gateway_reference],["Created",item.created_at?new Date(item.created_at).toLocaleString():"—"],["Receipt submitted",item.receipt_submitted_at?new Date(item.receipt_submitted_at).toLocaleString():"—"],["Verified",item.verified_at?new Date(item.verified_at).toLocaleString():"—"],["Verified by",item.verified_by],["Rejection reason",item.rejection_reason]];
              modal.innerHTML="<div class=stc-admin-edit-card><div class=stc-admin-panel-heading><div><h3>Payment details</h3><p>"+esc(item.reference||"")+"</p></div><button type=button id=stcPaymentDetailClose>×</button></div><dl class=stc-payment-detail-list>"+pairs.map(pair=>"<div><dt>"+esc(pair[0])+"</dt><dd>"+esc(pair[1]||"—")+"</dd></div>").join("")+"</dl><p class=stc-account-status>Financial records are retained for audit purposes and cannot be manually deleted.</p></div>";
              root().appendChild(modal);$("#stcPaymentDetailClose",modal).onclick=()=>modal.remove();return;
            }
            const exporter=event.target.closest("#stcPaymentExport");
            if(exporter){
              const cols=["reference","client_name","client_email","invoice_reference","amount","currency","method","status","transaction_reference","gateway_reference","created_at","receipt_submitted_at","verified_at","verified_by","rejection_reason"];
              const quote=v=>String(v??"").replaceAll("\\","\\\\").replaceAll(",",";");
              const csv=[cols.join(","),...items.map(row=>cols.map(k=>quote(row[k])).join(","))].join("\\r\\n");
              const blob=new Blob([csv],{type:"text/csv;charset=utf-8"}),url=URL.createObjectURL(blob),link=document.createElement("a");link.href=url;link.download="stc-payment-transactions.csv";link.click();URL.revokeObjectURL(url);return;
            }
            const receipt=event.target.closest("[data-payment-receipt-id]");
            const approve=event.target.closest("[data-payment-approve-id]");
            const reject=event.target.closest("[data-payment-reject-id]");
            try{
              if(receipt){const result=await request("/api/admin/payments/"+encodeURIComponent(receipt.dataset.paymentReceiptId)+"/receipt");if(result.url)window.open(result.url,"_blank","noopener");return;}
              if(approve){if(!window.confirm("Approve this bank transfer receipt and add the payment to the invoice balance?"))return;approve.disabled=true;await request("/api/admin/payments/"+encodeURIComponent(approve.dataset.paymentApproveId)+"/verify",{method:"POST",body:JSON.stringify({decision:"approve"})});await renderDashboard();return;}
              if(reject){const reason=window.prompt("Enter the reason for rejecting this payment receipt:");if(!reason||!reason.trim())return;reject.disabled=true;await request("/api/admin/payments/"+encodeURIComponent(reject.dataset.paymentRejectId)+"/verify",{method:"POST",body:JSON.stringify({decision:"reject",rejection_reason:reason.trim()})});await renderDashboard();return;}
            }catch(error){window.alert(error.message);}
          });
          const settingsForm=$("#stcPaymentSettingsForm",root());
          if(settingsForm){
            const status=$("#stcPaymentSettingsStatus",settingsForm);
            request("/api/admin/payment-settings").then(({settings})=>{
              for(const key of ["bank_name","account_name","account_number","transfer_instructions"]){const field=settingsForm.elements.namedItem(key);if(field)field.value=settings?.[key]||"";}
            }).catch(error=>{status.textContent=error.message;});
            settingsForm.addEventListener("submit",async event=>{
              event.preventDefault();const submit=settingsForm.querySelector('[type="submit"]');submit.disabled=true;status.textContent="Saving bank details…";
              try{const payload=Object.fromEntries(new FormData(settingsForm).entries());const result=await request("/api/admin/payment-settings",{method:"PUT",body:JSON.stringify(payload)});status.textContent=result.message||"Bank details saved.";status.classList.add("is-success");}
              catch(error){status.textContent=error.message;status.classList.add("is-error");}
              finally{submit.disabled=false;}
            });
          }
        }

        if(requestedResource==="awards"&&role==="super_admin"){
          const issue=$("#stcIssueAwardButton"),modal=$("#stcAdminCreateModal",root());
          issue?.addEventListener("click",async()=>{
            modal.innerHTML='<div class="stc-admin-edit-card stc-award-issue-card"><div class="stc-admin-panel-heading"><div><span class="stc-admin-eyebrow">STC RECOGNITION PROGRAMME</span><h3>Issue an official award</h3><p>Recognise excellence, leadership, innovation, participation or outstanding contribution across the STC community.</p></div><button type="button" id="stcAwardClose" aria-label="Close">×</button></div><form id="stcAwardForm" class="stc-award-form"><label class="stc-field">Recipient<select name="user_id" id="stcAwardRecipient" required><option value="">Loading STC members…</option></select></label><label class="stc-field">Award title<select name="award_title_preset" id="stcAwardTitlePreset" required><option value="">Select award title</option><option>Employee of the Year</option><option>Student of the Year</option><option>Outstanding Performance Award</option><option>Excellence in Service Award</option><option>Leadership Excellence Award</option><option>Innovation Award</option><option>Best Graduating Trainee</option><option>Most Improved Participant</option><option>Community Impact Award</option><option>Long Service Award</option><option>Certificate of Appreciation</option><option value="custom">Other / Custom title</option></select></label><label class="stc-field" id="stcAwardCustomTitleWrap" hidden>Custom award title<input name="award_title" id="stcAwardCustomTitle" maxlength="180" placeholder="Enter a custom award title"></label><label class="stc-field">Award category<select name="award_type" required><option value="">Select category</option><option>Achievement</option><option>Excellence</option><option>Leadership</option><option>Innovation</option><option>Participation</option><option>Appreciation</option><option>Service</option><option>Academic Excellence</option><option>Professional Excellence</option><option>Community Impact</option><option>Special Recognition</option></select></label><label class="stc-field">Recognition level<select name="award_level" required><option>Standard</option><option>Bronze</option><option>Silver</option><option>Gold</option><option>Platinum</option><option>Distinguished</option><option>Lifetime</option></select></label><label class="stc-field">Award scope<select name="award_scope" required><option>Individual</option><option>Team</option><option>Organisation</option><option>Institution</option></select></label><label class="stc-field">Recipient role<select name="recipient_role"><option value="">Select role</option><option>Student</option><option>Graduate</option><option>Staff</option><option>Trainer</option><option>Client</option><option>SIWES Participant</option><option>Volunteer</option><option>Partner</option><option>Other</option></select></label><label class="stc-field">Award year<select name="award_year" required><option value="2023">2023</option><option value="2024">2024</option><option value="2025">2025</option><option value="2026">2026</option><option value="2027">2027</option><option value="2028">2028</option><option value="2029">2029</option></select></label><label class="stc-field">Recognition period<input name="award_period" maxlength="100" placeholder="e.g. January – December 2026"></label><label class="stc-field">Achievement date<input name="achievement_date" type="date"></label><label class="stc-field">Award criteria / basis<textarea name="award_criteria" rows="3" maxlength="1500" placeholder="e.g. Performance, leadership, attendance, innovation or contribution criteria"></textarea></label><label class="stc-field">Citation / reason for recognition<textarea name="description" rows="4" maxlength="2000" placeholder="Describe the achievement, contribution or reason for this award."></textarea></label><div class="stc-award-notice"><strong>Official STC award</strong><span>The award will be added to the recipient&#39;s STC workspace and receive a unique award reference.</span></div><div class="stc-admin-edit-actions"><button type="button" class="stc-admin-edit-cancel" id="stcAwardCancel">Cancel</button><button type="submit" class="stc-auth-submit">Issue award</button></div><p id="stcAwardStatus" class="stc-account-status" aria-live="polite"></p></form></div>';
            modal.classList.remove("hidden");const close=()=>modal.classList.add("hidden");$("#stcAwardClose",modal).onclick=close;$("#stcAwardCancel",modal).onclick=close;
            const titlePreset=$("#stcAwardTitlePreset",modal),customWrap=$("#stcAwardCustomTitleWrap",modal),customTitle=$("#stcAwardCustomTitle",modal);titlePreset.addEventListener("change",()=>{const custom=titlePreset.value==="custom";customWrap.hidden=!custom;customTitle.required=custom;});
            const recipient=$("#stcAwardRecipient",modal);
            try{const data=await request("/api/admin/profiles");const members=(data.items||[]).filter(x=>x.user_id&&x.account_status!=="suspended"&&x.account_status!=="locked");recipient.innerHTML='<option value="">Choose a recipient</option>'+members.map(x=>'<option value="'+esc(x.user_id)+'">'+esc(x.full_name||"Name not provided")+' — '+esc(x.email||x.account_type||"STC member")+'</option>').join("");if(!members.length)recipient.innerHTML='<option value="">No eligible STC accounts found</option>';}
            catch(error){recipient.innerHTML='<option value="">Could not load recipients</option>';$("#stcAwardStatus",modal).textContent=error.message;}
            $("#stcAwardForm",modal).addEventListener("submit",async event=>{event.preventDefault();const form=event.currentTarget,button=form.querySelector('button[type="submit"]'),status=$("#stcAwardStatus",modal),payload=Object.fromEntries(new FormData(form).entries());button.disabled=true;button.textContent="Issuing…";try{const result=await request("/api/admin/awards",{method:"POST",body:JSON.stringify(payload)});status.textContent=result.message+" Award number: "+result.award.award_number;status.classList.add("is-success");await renderDashboard();}catch(error){status.textContent=error.message;status.classList.add("is-error");}finally{button.disabled=false;button.textContent="Issue award";}});
          });
        }
        if(requestedResource==="certificates"&&role==="super_admin")bindCertificateModule(items);
        if(requestedResource==="students"){
          request("/api/admin/students/activity").then(data=>{const target=$("#stcStudentActivity");if(!target)return;const rows=data.items||[];target.innerHTML=rows.length?'<div class="stc-table-wrap"><table><thead><tr><th>Date</th><th>Action</th><th>Student ID</th></tr></thead><tbody>'+rows.map(item=>'<tr><td>'+esc(item.created_at?new Date(item.created_at).toLocaleString():"—")+'</td><td>'+esc(item.action||"—")+'</td><td><code>'+esc(item.entity_id||"—")+'</code></td></tr>').join("")+'</tbody></table></div>':'<p class="stc-dash-empty">No student activity recorded yet.</p>';}).catch(error=>{const target=$("#stcStudentActivity");if(target)target.innerHTML='<p class="stc-account-status is-error">'+esc(error.message)+'</p>';});
        }
        if(requestedResource==="profiles"){
          request("/api/admin/profiles/activity").then(data=>{
            const target=$("#stcProfileActivity");if(!target)return;const rows=data.items||[];
            target.innerHTML=rows.length?'<div class="stc-table-wrap"><table><thead><tr><th>Date</th><th>Action</th><th>Account ID</th><th>Changed fields</th></tr></thead><tbody>'+rows.map(item=>'<tr><td>'+esc(item.created_at?new Date(item.created_at).toLocaleString():"—")+'</td><td>'+esc(item.action||"—")+'</td><td><code>'+esc(item.entity_id||"—")+'</code></td><td>'+esc(Array.isArray(item.details?.fields)?item.details.fields.join(", "):item.details?.scope||"—")+'</td></tr>').join("")+'</tbody></table></div>':'<p class="stc-dash-empty">No profile management activity has been recorded yet.</p>';
          }).catch(error=>{const target=$("#stcProfileActivity");if(target)target.innerHTML='<p class="stc-account-status is-error">'+esc(error.message)+'</p>';});
        }

        if(["profiles","students","clients","enrollments"].includes(requestedResource)){
          $("#stcProfileExport")?.addEventListener("click",()=>{
            const cols=requestedResource==="clients"?["full_name","email","company","phone","project_count","invoice_count","open_invoice_count","created_at"]:requestedResource==="students"?["full_name","email","student_number","phone","institution","department","study_level","training_count","completed_projects_count","created_at"]:requestedResource==="enrollments"?["student_name","email","course_name","mode","institution","department","study_level","placement_duration","start_date","supervisor","status","created_at"]:["full_name","email","account_type","phone","company","institution","department","study_level","student_number","email_verified","profile_complete","created_at"];
            const quote=value=>'"'+String(value??"").replaceAll('"','""')+'"';
            const csv=[cols.join(","),...items.map(item=>cols.map(key=>quote(item[key])).join(","))].join("\r\n");
            const blob=new Blob([csv],{type:"text/csv;charset=utf-8"}),url=URL.createObjectURL(blob),link=document.createElement("a");
            link.href=url;link.download=requestedResource==="clients"?"stc-client-directory.csv":requestedResource==="students"?"stc-student-directory.csv":requestedResource==="enrollments"?"stc-training-enrolments.csv":"stc-user-profiles.csv";link.click();URL.revokeObjectURL(url);
          });
        }

        if (requestedResource === "staff" && role === "super_admin") {
          Promise.all([
            request("/api/admin/staff/permissions"),
            request("/api/admin/staff/activity")
          ]).then(([permissionData, activityData]) => {
            staffRoleDefinitions = permissionData.roles || [];
            const roleSelect=$("#stcStaffRoleSelect");
            if(roleSelect) roleSelect.innerHTML='<option value="">Choose a role</option>'+staffRoleDefinitions.map(r=>'<option value="'+esc(r.role_key)+'">'+esc(r.label)+'</option>').join("");
            const permissionRoot=$("#stcStaffPermissions");
            const labels={profiles:"User profiles",students:"Student management",clients:"Client management",enrollments:"Training enrolments",certificates:"Certificates",awards:"Awards",enquiries:"Enquiries",projects:"Projects",quotes:"Quotes",invoices:"Invoices",payments:"Payments",tickets:"Support tickets",services:"Services",posts:"Posts & announcements",portfolio:"Portfolio",media:"Media library"};
            if(permissionRoot){
              const roleOptions=staffRoleDefinitions.map(r=>'<option value="'+esc(r.role_key)+'">'+esc(r.label)+'</option>').join("");
              permissionRoot.innerHTML='<div class="stc-role-admin-grid"><form id="stcCreateRoleForm" class="stc-role-create-form"><h4>Create a staff role</h4><label>Role name<input name="label" required maxlength="80" placeholder="e.g. Training Coordinator"></label><label>Role key<input name="role_key" required maxlength="40" pattern="[a-z][a-z0-9_]{1,39}" placeholder="training_coordinator"></label><label>Description<textarea name="description" rows="2" maxlength="500" placeholder="What this role is responsible for"></textarea></label><button class="stc-auth-submit" type="submit">Create role</button><p id="stcCreateRoleStatus" class="stc-account-status" aria-live="polite"></p></form><div class="stc-role-list-panel"><h4>Manage existing roles</h4><div id="stcRoleList"></div></div></div><section class="stc-permission-editor"><div class="stc-admin-panel-heading"><div><h4>Configure role permissions</h4><p>Choose a role, then grant or revoke Create, Read, Update and Delete access for each management area.</p></div><label class="stc-permission-role-select">Selected role<select id="stcPermissionRoleSelect">'+roleOptions+'</select></label></div><div id="stcPermissionGrid"></div><div class="stc-permission-save-row"><span id="stcPermissionSaveStatus" class="stc-account-status" aria-live="polite"></span><button type="button" class="stc-auth-submit" id="stcSavePermissions">Save permissions</button></div></section>';
              const roleList=$("#stcRoleList",permissionRoot);
              const renderRoles=()=>{roleList.innerHTML=staffRoleDefinitions.map(r=>'<article class="stc-role-list-item"><div><strong>'+esc(r.label)+'</strong><small>'+esc(r.role_key)+(r.is_system?' · Built-in role':' · Custom role')+'</small><p>'+esc(r.description||'No description provided.')+'</p></div><div class="stc-role-actions"><button type="button" data-role-edit="'+esc(r.role_key)+'">Edit</button>'+(r.is_system?'':'<button type="button" class="stc-staff-remove-button" data-role-delete="'+esc(r.role_key)+'">Delete</button>')+'</div></article>').join("");};
              renderRoles();
              const rolePicker=$("#stcPermissionRoleSelect",permissionRoot), grid=$("#stcPermissionGrid",permissionRoot);
              const permissionsForRole=()=>permissionData.permissions.filter(p=>p.role_key===rolePicker.value);
              const renderPermissionGrid=()=>{const rows=permissionsForRole();const map=Object.fromEntries(rows.map(p=>[p.resource_key,p]));grid.innerHTML='<div class="stc-table-wrap"><table class="stc-permission-table"><thead><tr><th>Management area</th><th>Create</th><th>Read</th><th>Update</th><th>Delete</th></tr></thead><tbody>'+permissionData.resources.map(resource=>{const p=map[resource]||{},supported=permissionData.capabilities?.[resource]||{};return '<tr><th>'+esc(labels[resource]||resource)+'</th>'+['create','read','update','delete'].map(action=>'<td><label class="stc-permission-check"><input type="checkbox" data-resource="'+esc(resource)+'" data-action="'+action+'" '+(p['can_'+action]?'checked':'')+' '+(!supported[action]?'disabled title="Not currently supported for this module"':'')+' aria-label="'+esc(action)+' '+esc(labels[resource]||resource)+'"><span>'+action+'</span></label></td>').join("")+'</tr>';}).join("")+'</tbody></table></div>';};
              renderPermissionGrid();rolePicker.addEventListener("change",renderPermissionGrid);
              $("#stcSavePermissions",permissionRoot).addEventListener("click",async()=>{const button=$("#stcSavePermissions",permissionRoot),status=$("#stcPermissionSaveStatus",permissionRoot);button.disabled=true;button.textContent="Saving…";try{const permissions=permissionData.resources.map(resource=>{const p=permissionsForRole().find(x=>x.resource_key===resource)||{};const item={resource_key:resource};for(const action of ['create','read','update','delete']){const input=$('input[data-resource="'+resource+'"][data-action="'+action+'"]',grid);item['can_'+action]=Boolean(input?.checked);}return item;});await request("/api/admin/staff/permissions",{method:"PUT",body:JSON.stringify({role_key:rolePicker.value,permissions})});permissionData.permissions=permissionData.permissions.filter(p=>p.role_key!==rolePicker.value).concat(permissions.map(p=>({role_key:rolePicker.value,...p})));status.textContent="Permissions saved and enforced by the server.";status.classList.add("is-success");}catch(error){status.textContent=error.message;status.classList.add("is-error");}finally{button.disabled=false;button.textContent="Save permissions";}});
              $("#stcCreateRoleForm",permissionRoot).addEventListener("submit",async event=>{event.preventDefault();const form=event.currentTarget,button=$('button[type="submit"]',form),status=$("#stcCreateRoleStatus",form);button.disabled=true;try{const payload=Object.fromEntries(new FormData(form).entries());const result=await request("/api/admin/staff/roles",{method:"POST",body:JSON.stringify(payload)});staffRoleDefinitions.push(result.item);permissionData.roles=staffRoleDefinitions;const option=document.createElement("option");option.value=result.item.role_key;option.textContent=result.item.label;rolePicker.append(option);rolePicker.value=result.item.role_key;permissionData.permissions.push(...permissionData.resources.map(resource_key=>({role_key:result.item.role_key,resource_key,can_create:false,can_read:false,can_update:false,can_delete:false})));renderRoles();renderPermissionGrid();form.reset();status.textContent="Role created. Grant its permissions before assigning it to staff.";}catch(error){status.textContent=error.message;status.classList.add("is-error");}finally{button.disabled=false;}});
              roleList.addEventListener("click",async event=>{const edit=event.target.closest("[data-role-edit]"),del=event.target.closest("[data-role-delete]");if(edit){const role=staffRoleDefinitions.find(r=>r.role_key===edit.dataset.roleEdit);const label=window.prompt("Role display name:",role.label);if(label===null)return;const description=window.prompt("Role description:",role.description||"");if(description===null)return;try{const result=await request("/api/admin/staff/roles/"+encodeURIComponent(role.role_key),{method:"PATCH",body:JSON.stringify({label,description})});Object.assign(role,result.item);const option=Array.from(rolePicker.options).find(o=>o.value===role.role_key);if(option)option.textContent=role.label;renderRoles();}catch(error){window.alert(error.message);}}if(del){const role=staffRoleDefinitions.find(r=>r.role_key===del.dataset.roleDelete);if(!window.confirm("Delete the custom role "+role.label+"? This cannot be undone."))return;try{await request("/api/admin/staff/roles/"+encodeURIComponent(role.role_key),{method:"DELETE"});staffRoleDefinitions=staffRoleDefinitions.filter(r=>r.role_key!==role.role_key);permissionData.roles=staffRoleDefinitions;permissionData.permissions=permissionData.permissions.filter(p=>p.role_key!==role.role_key);Array.from(rolePicker.options).find(o=>o.value===role.role_key)?.remove();renderRoles();renderPermissionGrid();}catch(error){window.alert(error.message);}}});
            }
            const activityRoot=$("#stcStaffActivity");
            if(activityRoot){const rows=activityData.items||[];activityRoot.innerHTML=rows.length?'<div class="stc-table-wrap"><table><thead><tr><th>Date</th><th>Action</th><th>Staff account ID</th><th>Details</th></tr></thead><tbody>'+rows.map(item=>'<tr><td>'+esc(item.created_at?new Date(item.created_at).toLocaleString():"—")+'</td><td>'+esc(item.action||"—")+'</td><td><code>'+esc(item.entity_id||"—")+'</code></td><td>'+esc(JSON.stringify(item.details||{}))+'</td></tr>').join("")+'</tbody></table></div>':'<p class="stc-dash-empty">No staff administration activity has been recorded yet.</p>';}
          }).catch(error => {
            const permissionRoot=$("#stcStaffPermissions"),activityRoot=$("#stcStaffActivity");
            if(permissionRoot)permissionRoot.innerHTML='<p class="stc-account-status is-error">'+esc(error.message)+'</p>';
            if(activityRoot)activityRoot.innerHTML='<p class="stc-account-status is-error">'+esc(error.message)+'</p>';
          });

        }
        const assignForm = $("#stcAssignStaffForm");
        if (assignForm) {
          const search = $("#stcStaffAccountSearch");
          const selectedId = $("#stcStaffSelectedUserId");
          const results = $("#stcStaffAccountResults");
          const selectedLabel = $("#stcStaffAccountSelected");
          let lookupTimer = null;
          let lookupSequence = 0;
          search?.addEventListener("input", () => {
            clearTimeout(lookupTimer);
            selectedId.value = "";
            selectedLabel.textContent = "";
            results.innerHTML = "";
            const term = search.value.trim();
            if (term.length < 2) return;
            results.innerHTML = '<p class="stc-staff-account-empty">Searching accounts…</p>';
            lookupTimer = setTimeout(async () => {
              const sequence = ++lookupSequence;
              try {
                const data = await request("/api/admin/staff/accounts?q=" + encodeURIComponent(term));
                if (sequence !== lookupSequence || search.value.trim() !== term) return;
                results.innerHTML = data.accounts.length ? data.accounts.map(item =>
                  '<button type="button" class="stc-staff-account-option" data-user-id="'+esc(item.user_id)+'" data-account-name="'+esc(item.name)+'" data-account-email="'+esc(item.email)+'"><strong>'+esc(item.name)+'</strong><span>'+esc(item.email)+'</span><small>'+esc(item.account_type)+(item.department?' · '+esc(item.department):'')+'</small></button>'
                ).join("") : '<p class="stc-staff-account-empty">No matching STC account found.</p>';
              } catch (error) {
                if (sequence === lookupSequence) results.innerHTML = '<p class="stc-staff-account-empty is-error">'+esc(error.message)+'</p>';
              }
            }, 250);
          });
          results?.addEventListener("click", event => {
            const option = event.target.closest("[data-user-id]");
            if (!option) return;
            selectedId.value = option.dataset.userId;
            search.value = option.dataset.accountName + " — " + option.dataset.accountEmail;
            selectedLabel.textContent = "Selected account: " + option.dataset.accountName + " (" + option.dataset.accountEmail + ")";
            results.innerHTML = "";
          });
        }
        assignForm?.addEventListener("submit", async event => {
          event.preventDefault();
          const submit = $("button[type=submit]", assignForm);
          submit.disabled = true;
          try {
            const payload = Object.fromEntries(new FormData(assignForm).entries());
            await request("/api/admin/staff", { method:"POST", body:JSON.stringify(payload) });
            const status = $("#stcAssignStaffStatus");
            status.textContent = "Staff role assigned successfully.";
            status.classList.add("is-success");
            assignForm.reset();
            setTimeout(() => location.hash = "#dashboard/staff/staff", 700);
          } catch (error) {
            const status = $("#stcAssignStaffStatus");
            status.textContent = error.message;
            status.classList.add("is-error");
          } finally { submit.disabled = false; }
        });
        return;
      }
      let content = "";
      if (role === "student") {
        const data = await request("/api/student/dashboard");
        const enrollments = data.enrollments || [];
        const certificates = data.certificates || [];
        const awards = data.awards || [];
        const notifications = data.notifications || [];
        const invoices=data.invoices||[];
        const payments=data.payments||[];
        const paymentSettings=data.payment_settings||null;
        workspaceCertificates = certificates;
        workspaceAwards = awards;
        const statusCounts = enrollments.reduce((counts, item) => {
          const status = String(item.status || "pending").toLowerCase().replaceAll("_", " ");
          counts[status] = (counts[status] || 0) + 1;
          return counts;
        }, {});
        const completedCount = enrollments.filter(item => /completed|certified/.test(String(item.status || "").toLowerCase())).length;
        const completionRate = enrollments.length ? Math.round(completedCount / enrollments.length * 100) : 0;
        const statusRows = Object.entries(statusCounts).slice(0, 5).map(([label, count]) => {
          const width = enrollments.length ? Math.round(count / enrollments.length * 100) : 0;
          return '<div class="stc-student-status-row"><div><span>'+esc(label.replace(/\\b\\w/g, char => char.toUpperCase()))+'</span><strong>'+count+'</strong></div><div class="stc-student-status-track"><i style="width:'+width+'%"></i></div></div>';
        }).join("");
        const profile = data.profile || {};
        const profileSummary = '<section class="stc-dash-panel stc-student-profile-summary"><div class="stc-student-profile-avatar">'+(profile.avatar_url ? '<img src="'+esc(profile.avatar_url)+'" alt="Student profile photo">' : '<span>'+esc((profile.full_name || name).split(/\\s+/).map(part=>part[0]).slice(0,2).join("").toUpperCase())+'</span>')+'</div><div class="stc-student-profile-copy"><span class="stc-admin-eyebrow">STUDENT PROFILE</span><h3>'+esc(profile.full_name || name)+'</h3><p>'+esc(profile.student_number || "Student number not assigned")+'</p><small>'+esc([profile.department,profile.study_level].filter(Boolean).join(" · ") || "Add your academic details to complete your profile")+'</small></div><span class="stc-student-institution">'+esc(profile.institution || "Institution not added")+'</span></section>';
        const progressPanel = '<section class="stc-dash-panel stc-student-progress"><div class="stc-admin-panel-heading"><div><span class="stc-admin-eyebrow">LEARNING ACTIVITY</span><h3>Training progress</h3></div><strong>'+completionRate+'%</strong></div><div class="stc-student-progress-track"><i style="width:'+completionRate+'%"></i></div><p>'+completedCount+' of '+enrollments.length+' training applications marked completed</p>'+(statusRows || '<p class="stc-dash-empty">Your training status breakdown will appear here after you apply for a programme.</p>')+'</section>';
        const quickLinks = '<section class="stc-student-quick-links"><a href="#page/training"><span>Explore programmes</span><strong>Find STC training opportunities <b>→</b></strong></a><a href="#page/contact"><span>Need assistance?</span><strong>Contact the STC team <b>→</b></strong></a></section>';
        content = '<div class="stc-dash-welcome"><div><span class="stc-auth-kicker">STUDENT WORKSPACE</span><h2>Welcome, '+esc(name)+'</h2><p>'+esc(profile.institution || "Your learning journey with STC starts here.")+'</p></div><span class="stc-dash-role">STUDENT</span></div><div class="stc-dash-metrics">'+metric("Training applications",enrollments.length)+metric("Certificates",certificates.length)+metric("Awards",awards.length)+metric("Notifications",notifications.length)+'</div>'+profileSummary+quickLinks+'<div class="stc-student-overview-grid">'+progressPanel+'<section class="stc-dash-panel stc-student-recent"><div class="stc-admin-panel-heading"><div><span class="stc-admin-eyebrow">YOUR RECORDS</span><h3>Recent training applications</h3></div></div>'+simpleTable("Training applications",enrollments,["course_name","mode","status","created_at"])+'</section></div><div class="stc-dash-grid">'+certificateWorkspaceCards(certificates)+awardWorkspaceCards(awards)+simpleTable("Recent notifications",notifications,["title","message","created_at"])+'</div>';

        if (requestedResource === "profile") {
          const p=data.profile||{};
          const fields=[p.full_name,p.phone,p.institution,p.department,p.study_level].filter(Boolean).length;
          const pct=Math.round(fields/5*100);
          content='<div class="stc-dash-welcome"><div><span class="stc-auth-kicker">ACCOUNT SETTINGS</span><h2>My student profile</h2><p>Manage your personal and academic information.</p></div><a href="#dashboard/student" class="stc-student-back-link">← Back to overview</a></div><section class="stc-dash-panel stc-student-profile-editor"><div class="stc-student-editor-heading"><div class="stc-student-profile-avatar">'+(p.avatar_url?'<img src="'+esc(p.avatar_url)+'" alt="Profile photo">':'<span>'+esc((p.full_name||name).split(/\\s+/).map(x=>x[0]).slice(0,2).join("").toUpperCase())+'</span>')+'</div><div><span class="stc-admin-eyebrow">PROFILE COMPLETION</span><h3>'+pct+'% complete</h3><div class="stc-student-progress-track"><i style="width:'+pct+'%"></i></div></div><label class="stc-student-photo-button" for="stcStudentAvatar">Change photo</label><input id="stcStudentAvatar" type="file" accept="image/png,image/jpeg,image/webp" hidden></div><form id="stcStudentProfileForm" class="stc-student-profile-form"><label class="stc-field">Full name<input name="full_name" maxlength="120" required value="'+esc(p.full_name||name)+'"></label><label class="stc-field">Email address<input value="'+esc(me.user?.email||"")+'" disabled></label><label class="stc-field">Phone number<input name="phone" maxlength="40" value="'+esc(p.phone||"")+'"></label><label class="stc-field">Institution<input name="institution" maxlength="180" required value="'+esc(p.institution||"")+'"></label><label class="stc-field">Department<input name="department" maxlength="160" required value="'+esc(p.department||"")+'"></label><label class="stc-field">Study level<input name="study_level" maxlength="80" required value="'+esc(p.study_level||"")+'"></label><label class="stc-field">STC student number<input value="'+esc(p.student_number||"Not assigned")+'" disabled></label><div class="stc-student-profile-actions"><button class="stc-auth-submit" type="submit">Save profile changes</button><p id="stcStudentProfileFormStatus" class="stc-account-status" aria-live="polite"></p></div></form><p class="stc-student-protected-note">Email and student number are protected identifiers. Contact STC support if either needs correction.</p></section>';
        } else if (requestedResource === "training") {
          const programmes = [
            ["Basic Computer Training","4 weeks","Computer fundamentals, file management, internet use and everyday digital confidence."],
            ["Microsoft Office Suite","6 weeks","Practical skills in Word, Excel, PowerPoint and productive office workflows."],
            ["Web Development","12 weeks","Learn HTML, CSS, JavaScript and the foundations of building websites."],
            ["Programming Basics","8 weeks","Build logical thinking and understand programming concepts through practice."],
            ["Graphic Design","8 weeks","Explore design principles and create useful visual communication materials."],
            ["Digital Skills / ICT","6 weeks","Develop confidence with essential digital tools and modern work practices."],
            ["Data Analysis","8 weeks","Learn spreadsheets, data cleaning, analysis, dashboards and practical reporting."],
            ["Virtual Assistant Training","6 weeks","Build practical remote-work skills in email, research and digital productivity."],
            ["SIWES / Industrial Training (IT) Placement","To be confirmed","Practical technology exposure, mentorship and workplace learning. Placement is subject to availability and review."]
          ];
          const programmeCards = programmes.map((course,index)=>'<article class="stc-student-programme-card"><span class="stc-admin-eyebrow">PROGRAMME '+String(index+1).padStart(2,"0")+'</span><h3>'+esc(course[0])+'</h3><span class="stc-student-programme-duration">'+esc(course[1])+'</span><p>'+esc(course[2])+'</p><button type="button" class="stc-student-apply-choice" data-student-course="'+esc(course[0])+'">Apply for this programme</button></article>').join("");
          const applications = enrollments.length ? '<div class="stc-student-application-list">'+enrollments.map(item=>'<article class="stc-student-application-card"><div><span class="stc-admin-eyebrow">APPLICATION · '+esc(item.created_at?new Date(item.created_at).toLocaleDateString():"Date not recorded")+'</span><h3>'+esc(item.course_name||"Training programme")+'</h3><p>'+esc(item.mode||"Mode not selected")+' · Start: '+esc(item.start_date||"To be agreed")+'</p></div><span class="stc-student-application-status">'+esc(String(item.status||"pending").replaceAll("_"," "))+'</span></article>').join("")+'</div>' : '<p class="stc-dash-empty">You have not submitted a training application yet. Choose a programme above to get started.</p>';
          content = '<div class="stc-dash-welcome"><div><span class="stc-auth-kicker">LEARNING & DEVELOPMENT</span><h2>Training & enrolment</h2><p>Explore STC programmes, submit an application and follow its review status.</p></div><a href="#dashboard/student" class="stc-student-back-link">← Back to overview</a></div><section class="stc-student-programme-intro"><div><span class="stc-admin-eyebrow">STC TRAINING CATALOGUE</span><h3>Choose a programme that fits your goals</h3><p>Programme duration is indicative. Fees, schedules, availability and final placement details are confirmed by STC during application review.</p></div></section><div class="stc-student-programme-grid">'+programmeCards+'</div><section class="stc-dash-panel stc-student-enrolment-form-panel"><div class="stc-admin-panel-heading"><div><span class="stc-admin-eyebrow">APPLICATION FORM</span><h3>Apply for a programme</h3><p>Submit your details to the STC team. Your application will appear in My applications below.</p></div></div><form id="stcStudentEnrollmentForm" class="stc-student-enrolment-form"><label class="stc-field">Programme<select name="course_name" id="stcStudentCourseChoice" required><option value="">Select a programme</option>'+programmes.map(course=>'<option value="'+esc(course[0])+'">'+esc(course[0])+'</option>').join("")+'</select></label><label class="stc-field">Preferred learning mode<select name="mode" required><option value="Physical">Physical</option><option value="Online">Online</option><option value="Hybrid">Hybrid</option></select></label><label class="stc-field">Institution<input name="institution" maxlength="180" value="'+esc(profile.institution||"")+'" required></label><label class="stc-field">Department / Course of study<input name="department" maxlength="160" value="'+esc(profile.department||"")+'" required></label><label class="stc-field">Current level<input name="study_level" maxlength="80" value="'+esc(profile.study_level||"")+'" required></label><label class="stc-field">Placement / training duration<input name="placement_duration" maxlength="80" placeholder="e.g. 3 months (if applicable)"></label><label class="stc-field">Preferred start date<input name="start_date" type="date" min="'+new Date().toISOString().slice(0,10)+'"></label><div class="stc-student-enrolment-actions"><button class="stc-auth-submit" type="submit">Submit training application</button><p id="stcStudentEnrollmentStatus" class="stc-account-status" aria-live="polite"></p></div></form></section><section class="stc-dash-panel stc-student-my-applications"><div class="stc-admin-panel-heading"><div><span class="stc-admin-eyebrow">APPLICATION HISTORY</span><h3>My applications</h3><p>Only your own applications are shown here. Application decisions are managed by STC.</p></div><strong>'+enrollments.length+' total</strong></div>'+applications+'</section>';
        } else if (requestedResource === "siwes") {
          const siwesRows=enrollments.filter(item=>/siwes|industrial training|\bIT\b|placement/i.test(String(item.course_name||"")));
          const siwesStatus=item=>{
            const status=String(item.status||"pending").toLowerCase();
            if(["approved","in_progress"].includes(status))return "Approved / in progress";
            if(["completed","certified"].includes(status))return "Completed";
            if(status==="rejected")return "Not approved";
            if(status==="withdrawn")return "Withdrawn";
            return "Awaiting review";
          };
          const records=siwesRows.length?'<div class="stc-student-siwes-records">'+siwesRows.map(item=>'<article class="stc-student-siwes-record"><div class="stc-student-learning-card-top"><span class="stc-admin-eyebrow">PLACEMENT APPLICATION</span><span class="stc-student-application-status">'+esc(siwesStatus(item))+'</span></div><h3>'+esc(item.course_name||"SIWES / Industrial Training")+'</h3><dl><div><dt>Institution</dt><dd>'+esc(item.institution||"Not recorded")+'</dd></div><div><dt>Department</dt><dd>'+esc(item.department||"Not recorded")+'</dd></div><div><dt>Duration</dt><dd>'+esc(item.placement_duration||"To be agreed")+'</dd></div><div><dt>Preferred start</dt><dd>'+esc(item.start_date||"To be confirmed")+'</dd></div><div><dt>Learning mode</dt><dd>'+esc(item.mode||"To be confirmed")+'</dd></div><div><dt>Submitted</dt><dd>'+esc(item.created_at?new Date(item.created_at).toLocaleDateString():"Not recorded")+'</dd></div></dl><p class="stc-student-siwes-note">'+esc(["approved","in_progress"].includes(String(item.status||"").toLowerCase())?"Your placement application is approved or in progress. Contact your STC coordinator for placement instructions and reporting arrangements.":["completed","certified"].includes(String(item.status||"").toLowerCase())?"This placement has been marked completed in your STC enrolment record.":"Your application is being reviewed by STC. Further placement instructions will be provided after review.")+'</p></article>').join("")+'</div>':'<div class="stc-student-learning-empty"><div class="stc-student-learning-empty-icon">IT</div><div><strong>You have no SIWES / IT placement application yet</strong><p>Apply for the SIWES / Industrial Training programme. STC will review your details and provide further placement instructions.</p><a class="stc-student-siwes-apply" href="#dashboard/student/training" data-open-siwes-training>Apply for SIWES / IT placement →</a></div></div>';
          const guide='<section class="stc-dash-panel stc-student-siwes-guide"><div class="stc-admin-panel-heading"><div><span class="stc-admin-eyebrow">PLACEMENT JOURNEY</span><h3>SIWES / IT activity centre</h3><p>Keep track of your industrial training placement and prepare for the required reporting activities.</p></div></div><div class="stc-student-siwes-steps"><article><span>01</span><strong>Apply</strong><p>Submit your SIWES / IT application and academic details.</p></article><article><span>02</span><strong>Placement review</strong><p>Wait for STC to review your application and communicate next steps.</p></article><article><span>03</span><strong>Placement & supervision</strong><p>Confirm your placement details and reporting arrangements with the STC coordinator.</p></article><article><span>04</span><strong>Logbook & final report</strong><p>Keep your institution logbook and prepare your final report as instructed by your school.</p></article></div></section>';
          const future='<section class="stc-dash-panel stc-student-siwes-guide"><div class="stc-admin-panel-heading"><div><span class="stc-admin-eyebrow">REPORTING TOOLS</span><h3>Logbook, attendance & supervisor reports</h3><p>These digital reporting tools are planned for a later STC release.</p></div><span class="stc-dash-role">Coming later</span></div><div class="stc-student-learning-empty"><div class="stc-student-learning-empty-icon">▤</div><div><strong>Digital logbook and supervisor portal are not active yet</strong><p>Weekly activity entries, attendance records, workplace supervisor assessments, uploaded logbook pages and final SIWES report submission are not currently stored by the student portal. Continue keeping your institution-approved records until STC activates these tools.</p></div></div></section>';
          content='<div class="stc-dash-welcome"><div><span class="stc-auth-kicker">INDUSTRIAL EXPERIENCE</span><h2>SIWES / Industrial Training</h2><p>Manage your placement application and follow the steps for your industrial training.</p></div><a href="#dashboard/student" class="stc-student-back-link">← Back to overview</a></div><div class="stc-dash-metrics stc-student-learning-metrics">'+metric("SIWES applications",siwesRows.length)+metric("Approved / active",siwesRows.filter(x=>["approved","in_progress"].includes(String(x.status||"").toLowerCase())).length)+metric("Completed",siwesRows.filter(x=>["completed","certified"].includes(String(x.status||"").toLowerCase())).length)+'</div><section class="stc-student-learning-section"><div class="stc-admin-panel-heading"><div><span class="stc-admin-eyebrow">YOUR PLACEMENT RECORDS</span><h3>My SIWES / IT applications</h3><p>Records are retrieved from your own STC student enrolments.</p></div><a class="stc-admin-edit-button" href="#dashboard/student/training">Browse programmes</a></div>'+records+'</section>'+guide+future;
        } else if (requestedResource === "certificates") {
          const certificateRows=certificates.slice().sort((a,b)=>new Date(b.issued_at||0)-new Date(a.issued_at||0));
          const certificateCard=c=>{
            const issued=c.issued_at?new Date(c.issued_at).toLocaleDateString("en",{day:"numeric",month:"long",year:"numeric"}):"Date not recorded";
            const verifyUrl=window.location.origin+"/?verify="+encodeURIComponent(c.certificate_number||"");
            const programmePeriod=(c.period_start_date||c.period_end_date)?'<div><dt>Programme period</dt><dd>'+esc(c.period_start_date||"Start not recorded")+(c.period_end_date?" – "+esc(c.period_end_date):"")+'</dd></div>':"";
            return '<article class="stc-student-certificate-card"><div class="stc-student-certificate-card-head"><span class="stc-student-certificate-emblem">STC</span><span class="stc-student-certificate-status">Officially issued</span></div><span class="stc-admin-eyebrow">CERTIFICATE CREDENTIAL</span><h3>'+esc(c.certificate_title||"Certificate of Completion")+'</h3><p class="stc-student-certificate-programme">'+esc(c.programme||"STC programme")+'</p><dl><div><dt>Certificate number</dt><dd>'+esc(c.certificate_number||"Not recorded")+'</dd></div><div><dt>Date issued</dt><dd>'+esc(issued)+'</dd></div><div><dt>Recipient</dt><dd>'+esc(c.recipient_name||profile.full_name||name)+'</dd></div>'+programmePeriod+(c.grade?'<div><dt>Grade / achievement</dt><dd>'+esc(c.grade)+'</dd></div>':"")+'</dl>'+(c.description?'<p class="stc-student-certificate-description">'+esc(c.description)+'</p>':"")+'<div class="stc-student-certificate-actions">'+(c.certificate_file_url?'<a class="stc-certificate-open" href="'+esc(c.certificate_file_url)+'" target="_blank" rel="noopener">Open certificate file</a>':'<button type="button" class="stc-certificate-open" data-certificate-print="'+esc(c.id)+'">View / Print certificate</button>')+'<a class="stc-student-certificate-verify" href="'+esc(verifyUrl)+'" target="_blank" rel="noopener">Verify credential ↗</a></div></article>';
          };
          const certEmpty='<section class="stc-dash-panel stc-student-certificate-empty"><div class="stc-student-learning-empty"><div class="stc-student-learning-empty-icon">✦</div><div><strong>No certificates have been issued to your account yet</strong><p>When STC officially issues a certificate for a completed programme, it will appear here with its certificate number and verification link. Certificates cannot be self-issued from this student account.</p><a href="#dashboard/student/learning" class="stc-student-certificate-cta">Review my learning records →</a></div></div></section>';
          content='<div class="stc-dash-welcome"><div><span class="stc-auth-kicker">ACHIEVEMENTS & CREDENTIALS</span><h2>My certificates</h2><p>View your official Stanley Tech Connect certificates and verify their authenticity.</p></div><a href="#dashboard/student" class="stc-student-back-link">← Back to overview</a></div><div class="stc-dash-metrics stc-student-learning-metrics">'+metric("Certificates issued",certificateRows.length)+metric("Course certificates",certificateRows.filter(c=>c.certificate_type==="course").length)+metric("Service certificates",certificateRows.filter(c=>c.certificate_type==="service").length)+'</div><section class="stc-student-certificate-intro"><div><span class="stc-admin-eyebrow">OFFICIAL STC RECORDS</span><h3>Your achievements, securely recorded</h3><p>Each issued certificate has a unique credential number. Use its verification link when an employer, institution or organisation needs to confirm its validity.</p></div><span class="stc-student-certificate-seal">STC<br><small>VERIFIED RECORD</small></span></section>'+(certificateRows.length?'<section class="stc-student-certificate-grid">'+certificateRows.map(certificateCard).join("")+'</section>':certEmpty)+'<section class="stc-dash-panel stc-student-certificate-help"><div class="stc-admin-panel-heading"><div><span class="stc-admin-eyebrow">CERTIFICATE SUPPORT</span><h3>Need help with a certificate?</h3><p>If you have completed a programme but cannot see your certificate, contact STC support with your programme name and student number. Certificate issue and corrections are handled by authorised STC administrators.</p></div><a href="#page/contact" class="stc-admin-edit-button">Contact STC</a></div></section>';
        } else if (requestedResource === "awards") {
          const awardRows=awards.slice().sort((a,b)=>new Date(b.issued_at||0)-new Date(a.issued_at||0));
          const awardCard=a=>{
            const issued=a.issued_at?new Date(a.issued_at).toLocaleDateString("en",{day:"numeric",month:"long",year:"numeric"}):"Date not recorded";
            const verifyUrl=window.location.origin+"/?award="+encodeURIComponent(a.award_number||"");
            return '<article class="stc-student-award-card"><div class="stc-student-award-head"><span class="stc-student-award-emblem">STC</span><span class="stc-student-award-issued">Officially issued</span></div><span class="stc-admin-eyebrow">'+esc(a.award_type||"RECOGNITION")+'</span><h3>'+esc(a.award_title||"STC Award")+'</h3><p class="stc-student-award-description">'+esc(a.description||"Official recognition from Stanley Tech Connect.")+'</p><dl><div><dt>Award number</dt><dd>'+esc(a.award_number||"Not recorded")+'</dd></div><div><dt>Date issued</dt><dd>'+esc(issued)+'</dd></div><div><dt>Award level</dt><dd>'+esc(a.award_level||"Standard")+'</dd></div><div><dt>Scope</dt><dd>'+esc(a.award_scope||"Individual")+'</dd></div><div><dt>Award year</dt><dd>'+esc(a.award_year||"Not recorded")+'</dd></div><div><dt>Achievement date</dt><dd>'+esc(a.achievement_date||"Not recorded")+'</dd></div>'+(a.award_period?'<div><dt>Award period</dt><dd>'+esc(a.award_period)+'</dd></div>':"")+(a.recipient_role?'<div><dt>Recognised role</dt><dd>'+esc(a.recipient_role)+'</dd></div>':"")+'</dl>'+(a.award_criteria?'<p class="stc-student-award-criteria"><strong>Recognition criteria:</strong> '+esc(a.award_criteria)+'</p>':"")+'<div class="stc-student-award-actions"><button type="button" class="stc-certificate-open" data-award-print="'+esc(a.id)+'">View / Print award</button><a href="'+esc(verifyUrl)+'" target="_blank" rel="noopener">Verify award ↗</a></div></article>';
          };
          const empty='<section class="stc-dash-panel"><div class="stc-student-learning-empty"><div class="stc-student-learning-empty-icon">★</div><div><strong>No awards have been issued to your account yet</strong><p>When STC officially recognises an achievement and issues an award, it will appear here with its award number and verification link. Students cannot create or issue their own awards.</p><a href="#dashboard/student/learning" class="stc-student-award-cta">Review my learning records →</a></div></div></section>';
          content='<div class="stc-dash-welcome"><div><span class="stc-auth-kicker">RECOGNITION & ACHIEVEMENT</span><h2>My awards & recognition</h2><p>View official awards and achievements issued to you by Stanley Tech Connect.</p></div><a href="#dashboard/student" class="stc-student-back-link">← Back to overview</a></div><div class="stc-dash-metrics stc-student-learning-metrics">'+metric("Awards received",awardRows.length)+metric("Individual awards",awardRows.filter(a=>String(a.award_scope||"").toLowerCase()==="individual").length)+metric("Group / team awards",awardRows.filter(a=>String(a.award_scope||"").toLowerCase()!=="individual").length)+'</div><section class="stc-student-award-intro"><div><span class="stc-admin-eyebrow">YOUR OFFICIAL RECOGNITION</span><h3>Celebrating your progress and contribution</h3><p>Every award displayed here has been issued through the authorised STC administration process and carries a unique award number for independent verification.</p></div><span class="stc-student-award-seal">STC<br><small>RECOGNITION</small></span></section>'+(awardRows.length?'<section class="stc-student-award-grid">'+awardRows.map(awardCard).join("")+'</section>':empty)+'<section class="stc-dash-panel stc-student-award-help"><div class="stc-admin-panel-heading"><div><span class="stc-admin-eyebrow">AWARD SUPPORT</span><h3>Questions about an award?</h3><p>Contact STC support if an achievement is missing or an award record contains an error. Award issue, amendment and revocation decisions remain with authorised STC administrators.</p></div><a class="stc-admin-edit-button" href="#page/contact">Contact STC</a></div></section>';
        } else if (requestedResource === "payments") {
          const money=(amount,currency="NGN")=>{try{return new Intl.NumberFormat("en-NG",{style:"currency",currency:currency||"NGN",maximumFractionDigits:2}).format(Number(amount||0));}catch{return (currency||"NGN")+" "+Number(amount||0).toLocaleString();}};
          const paidFor=invoice=>payments.filter(p=>String(p.invoice_id)===String(invoice.id)&&p.status==="success").reduce((sum,p)=>sum+Number(p.amount||0),0);
          const balanceFor=invoice=>Math.max(0,Number(invoice.amount||0)-paidFor(invoice));
          const invoiceRows=invoices.map(invoice=>{
            const paid=paidFor(invoice),balance=balanceFor(invoice),status=balance<=0?"paid":paid>0?"partially_paid":invoice.status||"pending";
            return '<article class="stc-student-invoice-card"><div class="stc-student-invoice-top"><span class="stc-admin-eyebrow">INVOICE · '+esc(invoice.reference||("INV-"+invoice.id))+'</span><span class="stc-student-payment-status is-'+esc(status)+'">'+esc(status.replaceAll("_"," "))+'</span></div><h3>'+esc(invoice.description||"STC training invoice")+'</h3><dl><div><dt>Invoice amount</dt><dd>'+money(invoice.amount,invoice.currency)+'</dd></div><div><dt>Paid</dt><dd>'+money(paid,invoice.currency)+'</dd></div><div><dt>Outstanding balance</dt><dd>'+money(balance,invoice.currency)+'</dd></div><div><dt>Due date</dt><dd>'+esc(invoice.due_date||"Not specified")+'</dd></div></dl>'+(balance>0?'<div class="stc-student-payment-actions"><button type="button" class="stc-auth-submit" data-student-paystack="'+esc(invoice.id)+'">Pay online with Paystack</button><button type="button" data-student-bank-toggle="'+esc(invoice.id)+'" class="stc-student-bank-toggle">Submit bank transfer receipt</button></div><form hidden class="stc-student-bank-form" id="student-bank-transfer-'+esc(invoice.id)+'" data-student-bank-form="'+esc(invoice.id)+'"><h4>Bank transfer submission</h4><p>Transfer the amount to the official STC account below, then submit your payment details for verification.</p><label class="stc-field">Amount transferred<input name="amount" type="number" min="1" max="'+balance.toFixed(2)+'" step="0.01" value="'+balance.toFixed(2)+'" required></label><label class="stc-field">Bank transaction reference<input name="transaction_reference" maxlength="120" required></label><label class="stc-field">Upload receipt (PDF, JPG, PNG or WEBP)<input name="receipt" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" required></label><button type="submit" class="stc-admin-edit-button">Submit receipt for verification</button><p class="stc-account-status" data-student-bank-status aria-live="polite"></p></form>':'<p class="stc-student-invoice-paid-note">This invoice has been fully paid. Thank you.</p>')+'</article>';
          }).join("");
          const paymentRows=payments.length?'<div class="stc-student-payment-history">'+payments.map(p=>'<article><div><strong>'+esc(p.reference||"Payment")+'</strong><small>'+esc(p.method==="bank_transfer"?"Bank transfer":p.method==="paystack"?"Paystack":p.method||"Payment")+' · '+esc(p.created_at?new Date(p.created_at).toLocaleString():"Date not recorded")+'</small>'+(p.transaction_reference?'<small>Transaction reference: '+esc(p.transaction_reference)+'</small>':"")+(p.rejection_reason?'<small class="is-error">Reason: '+esc(p.rejection_reason)+'</small>':"")+'</div><div class="stc-student-payment-history-side"><strong>'+money(p.amount,p.currency)+'</strong><span class="stc-student-payment-status is-'+esc(p.status||"pending")+'">'+esc(String(p.status||"pending").replaceAll("_"," "))+'</span>'+(p.receipt_url?'<a href="'+esc(p.receipt_url)+'" target="_blank" rel="noopener">View submitted receipt</a>':"")+'</div></article>').join("")+'</div>':'<p class="stc-dash-empty">No payments have been recorded yet.</p>';
          const bankDetails=paymentSettings&&paymentSettings.bank_name&&paymentSettings.account_number?'<section class="stc-student-bank-details"><span class="stc-admin-eyebrow">OFFICIAL STC BANK ACCOUNT</span><h3>Bank transfer details</h3><dl><div><dt>Bank</dt><dd>'+esc(paymentSettings.bank_name)+'</dd></div><div><dt>Account name</dt><dd>'+esc(paymentSettings.account_name||"Stanley Tech Connect")+'</dd></div><div><dt>Account number</dt><dd>'+esc(paymentSettings.account_number)+'</dd></div></dl>'+(paymentSettings.transfer_instructions?'<p>'+esc(paymentSettings.transfer_instructions)+'</p>':"")+'<small>Always confirm the account details displayed here before making a transfer. STC will update your invoice after verifying your receipt.</small></section>':'<section class="stc-student-bank-details"><h3>Bank transfer details unavailable</h3><p>STC has not published bank transfer details yet. Please use Paystack or contact STC Finance.</p></section>';
          content='<div class="stc-dash-welcome"><div><span class="stc-auth-kicker">FEES & TRANSACTIONS</span><h2>Payments & receipts</h2><p>Review your STC invoices, pay outstanding balances and track payment verification.</p></div><a href="#dashboard/student" class="stc-student-back-link">← Back to overview</a></div><div class="stc-dash-metrics stc-student-learning-metrics">'+metric("Invoices",invoices.length)+metric("Outstanding",invoices.filter(i=>balanceFor(i)>0).length)+metric("Successful payments",payments.filter(p=>p.status==="success").length)+metric("Awaiting verification",payments.filter(p=>p.status==="pending_verification").length)+'</div><section class="stc-student-payment-intro"><div><span class="stc-admin-eyebrow">SECURE STUDENT BILLING</span><h3>Manage your training fees</h3><p>Only invoices assigned to your student account are displayed. Online payments are verified through Paystack. Bank transfers remain pending until STC Finance confirms them.</p></div></section>'+bankDetails+'<section class="stc-student-payment-section"><div class="stc-admin-panel-heading"><div><span class="stc-admin-eyebrow">YOUR BILLING RECORDS</span><h3>My invoices</h3><p>Pay the outstanding balance on an invoice or submit a bank transfer receipt.</p></div></div>'+(invoiceRows||'<p class="stc-dash-empty">You do not have any invoices yet. STC will display your training fee invoice here when one is issued to your account.</p>')+'</section><section class="stc-student-payment-section"><div class="stc-admin-panel-heading"><div><span class="stc-admin-eyebrow">TRANSACTION HISTORY</span><h3>My payment history</h3><p>Track online transactions, bank transfer receipts and verification decisions.</p></div></div>'+paymentRows+'</section><p class="stc-student-payment-note">For billing corrections, refunds or payment matching issues, contact STC Finance. Never share your card PIN, OTP or banking password.</p>';
        } else if (requestedResource === "learning") {
          const activeLearning = enrollments.filter(item=>["approved","in_progress"].includes(String(item.status||"").toLowerCase()));
          const completedLearning = enrollments.filter(item=>["completed","certified"].includes(String(item.status||"").toLowerCase()));
          const waitingLearning = enrollments.filter(item=>["pending"].includes(String(item.status||"").toLowerCase()));
          const learningCard = item => {
            const status=String(item.status||"pending").toLowerCase();
            const isCompleted=["completed","certified"].includes(status);
            const isActive=["approved","in_progress"].includes(status);
            const label=isCompleted?"Completed":isActive?(status==="approved"?"Approved — awaiting learning start":"In progress"):"Awaiting application review";
            const description=isCompleted?"STC has marked this programme as completed. Check your certificates below for an issued credential.":isActive?"Your enrolment has been approved or started. Your trainer or STC coordinator will provide the learning schedule and materials.":"Your application is still under review. Learning access will be available after approval.";
            return '<article class="stc-student-learning-card"><div class="stc-student-learning-card-top"><span class="stc-admin-eyebrow">MY PROGRAMME</span><span class="stc-student-application-status">'+esc(label)+'</span></div><h3>'+esc(item.course_name||"STC training programme")+'</h3><p>'+esc(description)+'</p><dl><div><dt>Learning mode</dt><dd>'+esc(item.mode||"Not specified")+'</dd></div><div><dt>Preferred start</dt><dd>'+esc(item.start_date||"To be confirmed")+'</dd></div><div><dt>Application date</dt><dd>'+esc(item.created_at?new Date(item.created_at).toLocaleDateString():"Not recorded")+'</dd></div></dl><div class="stc-student-learning-progress"><div><span>Recorded status</span><strong>'+esc(isCompleted?"Complete":isActive?"Enrolled":"Not started")+'</strong></div><div class="stc-student-learning-track"><i class="'+(isCompleted?"is-complete":isActive?"is-active":"")+'"></i></div><small>Progress is based on the official enrolment status, not lesson-by-lesson activity.</small></div></article>';
          };
          const materialsPanel='<section class="stc-dash-panel stc-student-learning-materials"><div class="stc-admin-panel-heading"><div><span class="stc-admin-eyebrow">LEARNING RESOURCES</span><h3>Course materials & lessons</h3><p>Lesson notes, videos, downloadable files and trainer resources will appear here when they are published for your programme.</p></div><span class="stc-dash-role">Resource centre</span></div><div class="stc-student-learning-empty"><div class="stc-student-learning-empty-icon">▤</div><div><strong>No course materials have been assigned yet</strong><p>Your approved enrolments are listed above. STC will make learning resources available here once the course content workspace is set up and materials are assigned.</p></div></div></section>';
          const assignmentPanel='<section class="stc-dash-panel stc-student-learning-materials"><div class="stc-admin-panel-heading"><div><span class="stc-admin-eyebrow">PRACTICAL WORK</span><h3>Assignments & assessments</h3><p>Assignment instructions, submission deadlines, submitted work and trainer feedback.</p></div></div><div class="stc-student-learning-empty"><div class="stc-student-learning-empty-icon">✓</div><div><strong>Assignment workspace is not active yet</strong><p>There are no assignment or assessment records linked to the current student portal. This section is reserved for future course activities.</p></div></div></section>';
          content='<div class="stc-dash-welcome"><div><span class="stc-auth-kicker">STUDENT ACADEMIC SPACE</span><h2>My learning</h2><p>Review your approved programmes, completion records and learning resources.</p></div><a href="#dashboard/student" class="stc-student-back-link">← Back to overview</a></div><div class="stc-dash-metrics stc-student-learning-metrics">'+metric("Active programmes",activeLearning.length)+metric("Awaiting review",waitingLearning.length)+metric("Completed",completedLearning.length)+metric("Certificates issued",certificates.length)+'</div><section class="stc-student-learning-section"><div class="stc-admin-panel-heading"><div><span class="stc-admin-eyebrow">YOUR ENROLMENTS</span><h3>Programme progress</h3><p>Only programmes linked to your own student account are shown.</p></div><a class="stc-admin-edit-button" href="#dashboard/student/training">Explore training</a></div><div class="stc-student-learning-grid">'+(enrollments.length?enrollments.map(learningCard).join(""):'<p class="stc-dash-empty">You do not have any training applications yet. Browse STC programmes to begin.</p>')+'</div></section>'+materialsPanel+assignmentPanel+'<section class="stc-dash-panel stc-student-learning-materials"><div class="stc-admin-panel-heading"><div><span class="stc-admin-eyebrow">YOUR ACHIEVEMENTS</span><h3>Certificates</h3><p>Official credentials issued to your STC account.</p></div><strong>'+certificates.length+' issued</strong></div>'+certificateWorkspaceCards(certificates)+'</section>';
        }
      } else if (role === "client") {
        const data = await request("/api/client/dashboard");
        workspaceCertificates=data.certificates||[];
        content = '<div class="stc-dash-welcome"><div><span class="stc-auth-kicker">CLIENT WORKSPACE</span><h2>Welcome, '+esc(name)+'</h2><p>Keep track of your STC projects, service requests and payments.</p></div><span class="stc-dash-role">CLIENT</span></div><div class="stc-dash-metrics">'+metric("Projects",data.projects.length)+metric("Quotes",data.quotes.length)+metric("Invoices",data.invoices.length)+metric("Open support",data.tickets.filter(x=>x.status!=="closed").length)+'</div><div class="stc-dash-grid">'+simpleTable("My projects",data.projects,["title","service","status","progress"])+simpleTable("My quotes",data.quotes,["reference","title","amount","status"])+simpleTable("My invoices",data.invoices,["reference","description","amount","status"])+simpleTable("Support requests",data.tickets,["subject","priority","status","created_at"])+certificateWorkspaceCards(workspaceCertificates)+'</div>';
      } else {
        const resources = allowedResources;
        let overview = null;
        if (["super_admin","manager"].includes(role)) overview = await request("/api/admin/dashboard");
        const collections = role === "super_admin" ? [] : await Promise.all(resources.filter(x=>x!=="profiles"&&x!=="enrollments"&&x!=="certificates"&&x!=="awards"&&x!=="media").map(async resource => {
          try { const result=await request("/api/admin/"+resource); return {resource,items:result.items||[]}; }
          catch(error) { return {resource,items:[],error:error.message}; }
        }));
        const metrics = overview?.metrics || {};
        if (role === "super_admin") {
          const metricLabels = { enquiries:"Enquiries",projects:"Projects",invoices:"Invoices",tickets:"Support tickets" };
          const priorityMetrics = ["enquiries","projects","invoices","tickets"];
          const cards = priorityMetrics.map(key=>metric(metricLabels[key],metrics[key] ?? 0)).join("");
          const analytics = overview?.analytics || {};
          const attentionSignals = [
            {label:"Enquiries awaiting response",resource:"enquiries",values:analytics.enquiry_status,match:/new|pending|unanswered|open/i},
            {label:"Projects needing attention",resource:"projects",values:analytics.project_status,match:/blocked|delayed|on_hold|at_risk/i},
            {label:"Invoices awaiting payment",resource:"invoices",values:analytics.payment_status,match:/pending|overdue|unpaid/i},
            {label:"Open support tickets",resource:"tickets",values:analytics.ticket_status,match:/open|pending|unresolved/i}
          ];
          const attentionRows = attentionSignals.map(signal=>{
            const entries=Object.entries(signal.values||{});
            const count=entries.reduce((sum,[label,value])=>sum+(signal.match.test(label)?Number(value)||0:0),0);
            return { ...signal,count,available:entries.length>0 };
          });
          const availableAttention=attentionRows.filter(item=>item.available);
          const attentionTotal=availableAttention.reduce((sum,item)=>sum+item.count,0);
          const attention = '<section class="stc-admin-attention"><div class="stc-admin-attention-heading"><div><span class="stc-admin-eyebrow">FOLLOW-UP</span><h3>Needs attention</h3></div><span class="stc-admin-attention-total">'+(availableAttention.length?attentionTotal.toLocaleString():"—")+'</span></div>'+(availableAttention.length?'<div class="stc-admin-attention-list">'+attentionRows.filter(item=>item.available).map(item=>'<a href="#dashboard/admin/'+item.resource+'"><span>'+esc(item.label)+'</span><strong>'+item.count.toLocaleString()+'</strong><span aria-hidden="true">›</span></a>').join("")+'</div>':'<p class="stc-admin-attention-empty">Status summaries are not available yet. Open a management section to review records.</p>')+'</section>';
          const chart = attention+'<div class="stc-admin-customize-row"><div><span class="stc-admin-eyebrow">STC ANALYTICS</span><strong>Dashboard charts</strong></div><div class="stc-admin-dashboard-tools"><label class="stc-admin-period-filter">Monthly trend <select id="stcAdminChartPeriod" aria-label="Monthly activity chart period"><option value="3">Last 3 months</option><option value="6" selected>Last 6 months</option><option value="all">All available</option></select></label><button type="button" id="stcAdminCustomize" aria-expanded="false">Customize charts</button></div></div><div class="stc-admin-layout-controls" id="stcAdminLayoutControls" hidden><label>Chart columns <select data-layout-columns><option value="2">Two columns</option><option value="3">Three columns</option></select></label><label><input type="checkbox" data-layout-compact> Compact chart cards</label><button type="button" data-layout-reset>Reset chart layout</button></div><div class="stc-admin-chart-grid" id="stcAdminChartGrid">'+adminChartPanel("Monthly activity (recent six months)",analytics.monthly_activity,"monthly","line","",true)+adminChartPanel("Project status",analytics.project_status,"project","donut")+adminChartPanel("Enquiry status",analytics.enquiry_status,"enquiry","donut")+adminChartPanel("Payment status",analytics.payment_status,"payment","donut")+'</div>';
          content = '<div class="stc-admin-welcome"><div><span class="stc-admin-eyebrow">STC CONTROL CENTRE</span><h2>Good day, '+esc(name)+'</h2><p>Your business overview at a glance.</p></div><div class="stc-admin-welcome-meta"><span class="stc-admin-live-dot"></span><span>Administrator access</span><small>'+new Date().toLocaleDateString(undefined,{weekday:"long",day:"numeric",month:"long",year:"numeric"})+'</small></div></div><div class="stc-dash-metrics stc-admin-metrics">'+cards+'</div>'+chart;
        } else {
          const cards = overview ? Object.entries(metrics).map(([k,v])=>metric(k.replaceAll("_"," "),v)).join("") : collections.map(x=>metric(resourceNames[x.resource]||x.resource,x.items.length)).join("");
          const nav = resources.map(resource=>'<a href="#dashboard/staff/'+encodeURIComponent(resource)+'">'+esc(resourceNames[resource]||resource)+'</a>').join("");
          content = '<div class="stc-dash-welcome"><div><span class="stc-auth-kicker">STAFF WORKSPACE</span><h2>Welcome, '+esc(name)+'</h2><p>Your workspace is configured for your assigned responsibilities.</p></div><span class="stc-dash-role">'+esc(roleNames[role]||role)+'</span></div><nav class="stc-dash-resource-nav">'+nav+'</nav><div class="stc-dash-metrics">'+cards+'</div><div class="stc-dash-grid">'+collections.slice(0,4).map(x=>simpleTable(resourceNames[x.resource]||x.resource,x.items,Object.keys(x.items[0]||{}).slice(0,4))).join("")+'</div>';
        }
      }
      showAccount('<div class="stc-dashboard"><header class="stc-dash-top"><a class="stc-auth-brand" href="#home"><img src="/assets/logo.png" alt="STC"><span>STANLEY TECH CONNECT</span></a><div class="stc-dash-top-actions"><span>'+esc(roleNames[role]||role)+'</span>'+(role==="super_admin"?'<button id="stcAdminProfileButton" class="stc-admin-profile-trigger" type="button"><span class="stc-admin-profile-mini">A</span><span>My profile</span></button>':"")+'<button id="stcLogout" type="button">Sign out</button></div></header>'+"<div id=\"stcAdminProfileModal\" class=\"stc-own-profile-modal hidden\" role=\"dialog\" aria-modal=\"true\" aria-labelledby=\"stcOwnProfileTitle\"><section class=\"stc-own-profile-dialog\"><header><div><span class=\"stc-auth-kicker\">ACCOUNT SETTINGS</span><h2 id=\"stcOwnProfileTitle\">My administrator profile</h2></div><button type=\"button\" id=\"stcOwnProfileDismiss\" class=\"stc-own-profile-x\" aria-label=\"Close\">×</button></header><div id=\"stcAdminProfileBody\"><p class=\"stc-dash-empty\">Loading…</p></div></section></div>"+adminLayoutStart(role,"")+'<main class="stc-dash-main">'+content+'<div class="stc-dash-footer"><a href="#account/change-password">Change password</a><a href="#home">Visit public website</a></div></main>'+adminLayoutEnd(role)+'</div>');
      document.querySelectorAll("[data-certificate-print]").forEach(button=>button.addEventListener("click",()=>{const cert=workspaceCertificates.find(x=>String(x.id)===button.dataset.certificatePrint);if(cert)openCertificatePrint(cert);}));
      document.querySelectorAll("[data-award-print]").forEach(button=>button.addEventListener("click",()=>{const award=workspaceAwards.find(x=>String(x.id)===button.dataset.awardPrint);if(award)openAwardPrint(award);}));
      if (role === "super_admin") { bindAdminDashboard(); bindSuperAdminProfile(); }
      $("#stcLogout")?.addEventListener("click",()=>{clearSession();location.hash="#account/login";});
    } catch (error) {
      if (error.status === 401) clearSession();
      const expired = error.status === 401;
      showAccount('<div class="stc-auth-card stc-dashboard-error"><span class="stc-auth-kicker">WORKSPACE UNAVAILABLE</span><h2>'+(expired?'Your session has expired':'Your sign-in was successful, but the dashboard could not finish loading')+'</h2><p>'+esc(error.message)+'</p>'+(expired?'<a class="stc-auth-submit stc-auth-link-button" href="#account/login">Sign in again</a>':'<a class="stc-auth-submit stc-auth-link-button" href="#dashboard">Try loading dashboard again</a>')+'</div>');
    }
  }
  async function renderAwardVerification(number) {
    const safeNumber=String(number||"").trim();
    if(!safeNumber||safeNumber.length>100){showAccount(shell('<span class="stc-auth-kicker">AWARD VERIFICATION</span><h2>Award number required</h2><p>Open the verification link supplied with the STC award.</p><a class="stc-auth-submit stc-auth-link-button" href="#home">Return to STC website</a>','Verify STC award'));return;}
    showAccount('<div class="stc-certificate-verify-page"><a class="stc-auth-brand" href="#home"><img src="/assets/logo.png" alt="STC"><span>STANLEY TECH CONNECT</span></a><div class="stc-certificate-verify-loading"><span class="stc-auth-kicker">SECURE AWARD CHECK</span><h1>Verifying award</h1><p>Checking the official STC recognition register…</p></div></div>');
    try{
      const result=await request("/api/public/awards/"+encodeURIComponent(safeNumber));const a=result.award||{};
      showAccount('<div class="stc-certificate-verify-page"><a class="stc-auth-brand" href="#home"><img src="/assets/logo.png" alt="STC"><span>STANLEY TECH CONNECT</span></a><section class="stc-certificate-verify-card"><span class="stc-certificate-verify-check">✓</span><span class="stc-auth-kicker">OFFICIAL STC RECOGNITION REGISTER</span><h1>Award verified</h1><p class="stc-certificate-verify-subtitle">This award number matches an active issued record in the Stanley Tech Connect register.</p><dl><div><dt>Award number</dt><dd>'+esc(a.award_number||safeNumber)+'</dd></div><div><dt>Award title</dt><dd>'+esc(a.award_title||"STC Award")+'</dd></div><div><dt>Recipient</dt><dd>'+esc(a.recipient_name||"Not recorded")+'</dd></div><div><dt>Award category</dt><dd>'+esc(a.award_type||"Recognition")+'</dd></div><div><dt>Award level</dt><dd>'+esc(a.award_level||"Standard")+'</dd></div><div><dt>Scope</dt><dd>'+esc(a.award_scope||"Individual")+'</dd></div><div><dt>Date issued</dt><dd>'+esc(a.issued_at?new Date(a.issued_at).toLocaleDateString("en",{day:"numeric",month:"long",year:"numeric"}):"Not recorded")+'</dd></div><div><dt>Authorised by</dt><dd>'+esc(a.signer_name||"Stanley Tech Connect")+(a.signer_title?" · "+esc(a.signer_title):"")+'</dd></div></dl><p class="stc-certificate-verify-disclaimer">Verification confirms the award record and its current issued status. It does not independently confirm the identity of the person presenting it.</p><a class="stc-auth-submit stc-auth-link-button" href="#home">Visit STC website</a></section></div>');
    }catch(error){showAccount('<div class="stc-certificate-verify-page"><a class="stc-auth-brand" href="#home"><img src="/assets/logo.png" alt="STC"><span>STANLEY TECH CONNECT</span></a><section class="stc-certificate-verify-card is-invalid"><span class="stc-certificate-verify-cross">!</span><span class="stc-auth-kicker">OFFICIAL STC RECOGNITION REGISTER</span><h1>Award not verified</h1><p class="stc-certificate-verify-subtitle">No active issued award matches the number supplied. Check the number and try again, or contact STC support.</p><div class="stc-certificate-verify-number">'+esc(safeNumber)+'</div><a class="stc-auth-submit stc-auth-link-button" href="#page/contact">Contact STC</a></section></div>');}
  }
  async function renderCertificateVerification(number) {
    const safeNumber=String(number||"").trim();
    if(!safeNumber||safeNumber.length>100){
      showAccount(shell('<span class="stc-auth-kicker">CREDENTIAL VERIFICATION</span><h2>Certificate number required</h2><p>Open the verification link supplied with the STC certificate.</p><a class="stc-auth-submit stc-auth-link-button" href="#home">Return to STC website</a>','Verify STC certificate'));
      return;
    }
    showAccount('<div class="stc-certificate-verify-page"><a class="stc-auth-brand" href="#home"><img src="/assets/logo.png" alt="STC"><span>STANLEY TECH CONNECT</span></a><div class="stc-certificate-verify-loading"><span class="stc-auth-kicker">SECURE CREDENTIAL CHECK</span><h1>Verifying certificate</h1><p>Checking the official STC certificate register…</p></div></div>');
    try{
      const result=await request("/api/public/certificates/"+encodeURIComponent(safeNumber));
      const c=result.certificate||{};
      showAccount('<div class="stc-certificate-verify-page"><a class="stc-auth-brand" href="#home"><img src="/assets/logo.png" alt="STC"><span>STANLEY TECH CONNECT</span></a><section class="stc-certificate-verify-card"><span class="stc-certificate-verify-check">✓</span><span class="stc-auth-kicker">OFFICIAL STC REGISTER</span><h1>Certificate verified</h1><p class="stc-certificate-verify-subtitle">This certificate number matches an active record in the Stanley Tech Connect register.</p><dl><div><dt>Certificate number</dt><dd>'+esc(c.certificate_number||safeNumber)+'</dd></div><div><dt>Certificate title</dt><dd>'+esc(c.certificate_title||"STC Certificate")+'</dd></div><div><dt>Recipient</dt><dd>'+esc(c.recipient_name||"Not recorded")+'</dd></div><div><dt>Programme / service</dt><dd>'+esc(c.programme||c.service_name||"Not recorded")+'</dd></div><div><dt>Date issued</dt><dd>'+esc(c.issued_at?new Date(c.issued_at).toLocaleDateString("en",{day:"numeric",month:"long",year:"numeric"}):"Not recorded")+'</dd></div><div><dt>Authorised by</dt><dd>'+esc(c.signer_name||"Stanley Tech Connect")+(c.signer_title?" · "+esc(c.signer_title):"")+'</dd></div></dl><p class="stc-certificate-verify-disclaimer">Verification confirms the certificate record and its current issued status. It does not independently confirm the identity of the person presenting it.</p><a class="stc-auth-submit stc-auth-link-button" href="#home">Visit STC website</a></section></div>');
    }catch(error){
      showAccount('<div class="stc-certificate-verify-page"><a class="stc-auth-brand" href="#home"><img src="/assets/logo.png" alt="STC"><span>STANLEY TECH CONNECT</span></a><section class="stc-certificate-verify-card is-invalid"><span class="stc-certificate-verify-cross">!</span><span class="stc-auth-kicker">OFFICIAL STC REGISTER</span><h1>Certificate not verified</h1><p class="stc-certificate-verify-subtitle">No active issued certificate matches the number supplied. Check the number and try again, or contact STC support.</p><div class="stc-certificate-verify-number">'+esc(safeNumber)+'</div><a class="stc-auth-submit stc-auth-link-button" href="#page/contact">Contact STC</a></section></div>');
    }
  }
  async function handleStudentPaymentReturn(reference) {
    const safeReference=String(reference||"").trim();
    showAccount('<div class="stc-certificate-verify-page"><section class="stc-certificate-verify-loading"><span class="stc-auth-kicker">STC STUDENT PAYMENTS</span><h1>Confirming your payment</h1><p>Checking the transaction with Paystack. Please wait…</p></section></div>');
    try{
      if(!safeReference)throw new Error("Paystack did not return a transaction reference.");
      const result=await request("/api/student/payments/verify?reference="+encodeURIComponent(safeReference));
      window.alert(result.message||"Payment confirmed successfully.");
      window.location.replace("/#dashboard/student/payments");
    }catch(error){
      showAccount('<div class="stc-certificate-verify-page"><section class="stc-certificate-verify-card is-invalid"><span class="stc-certificate-verify-cross">!</span><span class="stc-auth-kicker">STC STUDENT PAYMENTS</span><h1>Payment not confirmed</h1><p class="stc-certificate-verify-subtitle">'+esc(error.message||"We could not verify this payment yet.")+'</p><p>Do not make another payment immediately. Check your payment history or contact STC Finance with your transaction reference.</p><div class="stc-certificate-verify-number">'+esc(safeReference||"Reference not supplied")+'</div><a class="stc-auth-submit stc-auth-link-button" href="/#dashboard/student/payments">Return to payments</a></section></div>');
    }
  }
  function render() {
    const hash = location.hash || "";
    const query = new URLSearchParams(location.search);
    const awardNumber = query.get("award");
    if (awardNumber) return renderAwardVerification(awardNumber);
    if (query.get("student-payment") === "verify") return handleStudentPaymentReturn(query.get("reference"));
    const verifyNumber = query.get("verify");
    if (verifyNumber) return renderCertificateVerification(verifyNumber);
    const queryReset = query.get("password-reset") === "1";
    if (queryReset || query.has("token")) return renderReset();
    if (hash === "#account/login") return renderLogin();
    if (hash === "#account/register") return renderRegister();
    if (hash === "#account/forgot-password") return renderForgot();
    if (hash.startsWith("#account/reset-password")) return renderReset();
    if (hash === "#account/change-password") return renderChangePassword();
    if (hash === "#dashboard" || hash.startsWith("#dashboard/")) return renderDashboard();
    if (!hash.startsWith("#account/") && !hash.startsWith("#dashboard/") && hash !== "#dashboard") {
      const el = document.getElementById(rootId);
      if (el) el.classList.add("hidden");
      $("#siteHeader")?.classList.remove("hidden");
      $("#stcAnnouncementBar")?.classList.remove("hidden");
      $("#siteFooter")?.classList.remove("hidden");
      if (!hash || hash === "#home") {
        $("#publicSite")?.classList.remove("hidden");
        $("#pageView")?.classList.add("hidden");
      }
    }
  }
  window.addEventListener("hashchange", render);
  window.addEventListener("pageshow", render);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", render, { once:true });
  else render();
  window.STCAccount = { render, logout:clearSession };
})();