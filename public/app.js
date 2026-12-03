const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const esc = value => String(value ?? "").replace(/[&<>"']/g, ch => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[ch]));
const money = (amount, currency = "NGN") => new Intl.NumberFormat("en-NG", { style:"currency", currency, maximumFractionDigits:2 }).format(Number(amount || 0));
const date = value => value ? new Date(value).toLocaleDateString("en-NG", { day:"numeric", month:"short", year:"numeric" }) : "—";
const toast = (message, error = false) => {
  const el = $("#toast"); el.textContent = message; el.classList.toggle("error", error); el.classList.add("show");
  clearTimeout(toast.timer); toast.timer = setTimeout(() => el.classList.remove("show"), 3600);
};
async function api(url, options = {}) {
  const headers = { "Content-Type":"application/json", ...(options.headers || {}) };
  const response = await fetch(url, { ...options, headers });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}
$("#mobileMenu").addEventListener("click", () => {
  const menu = $("#mainNav"), button = $("#mobileMenu");
  const open = menu.classList.toggle("open");
  button.setAttribute("aria-expanded", String(open));
  button.setAttribute("aria-label", open ? "Close menu" : "Toggle menu");
});
$$(".main-nav a").forEach(link => link.addEventListener("click", () => $("#mainNav").classList.remove("open")));
$("#year").textContent = new Date().getFullYear();

function initHomeVisuals() {
  const header = $("#siteHeader");
  const navLinks = Array.from(document.querySelectorAll(".main-nav a"));
  const updateHeader = () => {
    if (!header) return;
    const hash = location.hash || "#home";
    const isHome = !hash.startsWith("#page/") && !hash.startsWith("#service/");
    header.classList.toggle("is-home", isHome);
    header.classList.toggle("scrolled", !isHome || window.scrollY > 20);
    const activeHref = hash.startsWith("#service/") ? "#page/services" :
      hash.startsWith("#page/") ? "#page/" + hash.slice(6).split(/[/?]/)[0] : "#home";
    navLinks.forEach(link => link.classList.toggle("active", link.getAttribute("href") === activeHref));
  };
  window.addEventListener("scroll", updateHeader, { passive:true });
  window.addEventListener("hashchange", updateHeader);
  updateHeader();

  const slides = Array.from(document.querySelectorAll(".hero-slide"));
  const indicators = Array.from(document.querySelectorAll(".hero-indicator"));
  if (slides.length) {
    let current = Math.max(0, slides.findIndex(slide => slide.classList.contains("is-active")));
    const showSlide = index => {
      current = (index + slides.length) % slides.length;
      slides.forEach((slide,i) => slide.classList.toggle("is-active", i === current));
      indicators.forEach((button,i) => {
        const active = i === current;
        button.classList.toggle("is-active", active);
        button.setAttribute("aria-pressed", String(active));
      });
    };
    indicators.forEach(button => button.addEventListener("click", () => showSlide(Number(button.dataset.slideTo) || 0)));
    window.setInterval(() => showSlide(current + 1), 30000);
  }

  const counters = Array.from(document.querySelectorAll(".counter[data-count]"));
  const reducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const finishCounter = node => {
    node.textContent = Number(node.dataset.count || 0).toLocaleString("en-NG") + (node.dataset.suffix || "");
  };
  if (reducedMotion || !("IntersectionObserver" in window)) {
    counters.forEach(finishCounter);
  } else {
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        const node = entry.target;
        observer.unobserve(node);
        const end = Number(node.dataset.count || 0), suffix = node.dataset.suffix || "";
        const duration = 1800, start = performance.now();
        const tick = now => {
          const progress = Math.min((now - start) / duration, 1);
          const eased = 1 - Math.pow(1 - progress, 3);
          node.textContent = Math.floor(eased * end).toLocaleString("en-NG") + suffix;
          if (progress < 1) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
    }, { threshold:.3 });
    counters.forEach(node => observer.observe(node));
  }
}
initHomeVisuals();

function initScrollReveals() {
  const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const revealSelector = [
    "#publicSite > section:not(.hero)",
    "#publicSite .section-head",
    "#publicSite .service-card",
    "#publicSite .why-grid article",
    "#publicSite .testimonials-grid article",
    "#publicSite .stc-service-card",
    "#publicSite .portfolio-tile",
    "#publicSite .stc-training-benefit-grid article",
    "#publicSite .contact-detail",
    "#publicSite .lovable-about-team-card",
    "#publicSite .lovable-about-values-grid article",
    "#publicSite .lovable-about-award-grid figure"
  ].join(",");
  const reveal = () => {
    const nodes = document.querySelectorAll(revealSelector);
    if (reduceMotion || !("IntersectionObserver" in window)) {
      nodes.forEach(node => node.classList.add("stc-reveal-visible"));
      return;
    }
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add("stc-reveal-visible");
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.12, rootMargin: "0px 0px -36px 0px" });
    nodes.forEach((node, index) => {
      if (node.dataset.stcRevealReady) return;
      node.dataset.stcRevealReady = "true";
      node.classList.add("stc-reveal");
      node.style.setProperty("--stc-reveal-delay", (Math.min(index % 4, 3) * 75) + "ms");
      observer.observe(node);
    });
  };
  reveal();
  const site = document.querySelector("#publicSite");
  if (site && "MutationObserver" in window) {
    let queued = false;
    const mutationObserver = new MutationObserver(() => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; reveal(); });
    });
    mutationObserver.observe(site, { childList: true, subtree: true });
  }
  window.addEventListener("hashchange", () => requestAnimationFrame(reveal));
}
initScrollReveals();

$("#enquiryForm").addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.currentTarget; const button = $("button[type=submit]", form);
  const status = $("#enquiryStatus"); button.disabled = true; status.textContent = "Sending your enquiry…";
  try {
    const body = Object.fromEntries(new FormData(form));
    const result = await api("/api/enquiries", { method:"POST", body:JSON.stringify(body) });
    status.textContent = `${result.message} Reference: STC-${result.reference}`;
    form.reset(); toast("Your project enquiry has been submitted.");
  } catch (error) { status.textContent = error.message; toast(error.message, true); }
  finally { button.disabled = false; }
});

// The dedicated Contact page is rendered dynamically, so use delegated submission handling.
document.addEventListener("submit", async event => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement) || form.id !== "stcContactRouteForm") return;
  event.preventDefault();
  const button = form.querySelector('button[type="submit"]');
  const status = form.querySelector("#contactRouteStatus");
  if (button) button.disabled = true;
  if (status) { status.className = "form-status"; status.textContent = "Sending your message securely…"; }
  try {
    const body = Object.fromEntries(new FormData(form));
    body.service = body.subject || "General enquiry";
    const result = await api("/api/enquiries", { method: "POST", body: JSON.stringify(body) });
    if (status) { status.className = "form-status is-success"; status.textContent = result.message + " Reference: STC-" + result.reference; status.setAttribute("role", "status"); }
    form.reset();
    toast("Your message has been submitted successfully.");
  } catch (error) {
    if (status) { status.className = "form-status is-error"; status.textContent = error.message || "We could not submit your message. Please try again."; status.setAttribute("role", "alert"); }
    toast(error.message || "Message submission failed.", true);
  } finally {
    if (button) button.disabled = false;
  }
});

function renderSTCAnnouncements(posts = window.stcPosts || []) {
  const track = $("#stcAnnouncementTrack");
  if (!track) return;
  const cleanPosts = (Array.isArray(posts) ? posts : []).filter(post => post && post.title);
  const items = cleanPosts.length ? cleanPosts.slice(0, 12).map(post => ({ title: post.title, excerpt: post.excerpt || "" })) : [{ title: "Welcome to Stanley Tech Connect", excerpt: "Learn • Build • Create • Connect" }, { title: "Explore our services and practical technology training", excerpt: "" }];
  const markup = items.map(item => "<span class=\"stc-marquee-item\"><b>" + esc(item.title) + "</b>" + (item.excerpt ? "<small> — " + esc(item.excerpt) + "</small>" : "") + "</span><span class=\"stc-marquee-star\" aria-hidden=\"true\">✦</span>").join("");
  track.innerHTML = markup + markup;
  track.setAttribute("aria-label", cleanPosts.length ? "Latest published STC posts and announcements" : "STC welcome announcements");
}
function initSTCAnnouncementControls() {
  const bar = $("#stcAnnouncementBar"), toggle = $("#stcMarqueeToggle");
  if (!bar || !toggle) return;
  toggle.addEventListener("click", () => { const paused = bar.classList.toggle("is-paused"); toggle.textContent = paused ? "▶" : "Ⅱ"; toggle.setAttribute("aria-label", paused ? "Resume announcements" : "Pause announcements"); toggle.setAttribute("aria-pressed", String(paused)); });
}
function initSTCStockVideos() {
  const videos = [...document.querySelectorAll(".stc-stock-video")];
  if (!videos.length) return;
  const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  videos.forEach(video => { video.muted = true; video.playsInline = true; });
  if (reduceMotion || !("IntersectionObserver" in window)) return;
  const observer = new IntersectionObserver(entries => entries.forEach(entry => { const video = entry.target; if (entry.isIntersecting) { if (video.readyState === 0) video.load(); video.play().catch(() => {}); } else video.pause(); }), { threshold: 0.2 });
  videos.forEach(video => observer.observe(video));
}
initSTCAnnouncementControls();
async function refreshSTCAnnouncements() {
  if (document.visibilityState !== "visible") return;
  try {
    const result = await api("/api/public/posts");
    window.stcPosts = result.posts || [];
    renderSTCAnnouncements(window.stcPosts);
  } catch (error) { /* Keep the last successfully loaded announcements visible. */ }
}
window.setInterval(refreshSTCAnnouncements, 60000);
document.addEventListener("visibilitychange", refreshSTCAnnouncements);

initSTCStockVideos();

async function loadPublic() {
  const [services, portfolio, posts, graduates] = await Promise.allSettled([
    api("/api/public/services"), api("/api/public/portfolio"), api("/api/public/posts"), api("/api/public/graduates")
  ]);
  const fallbackServices = [
    { slug:"web-development", name:"Web Development" },
    { slug:"graphic-design", name:"Graphic Design" },
    { slug:"computer-training", name:"Computer Training" },
    { slug:"it-consulting", name:"IT Consulting" },
    { slug:"student-projects", name:"Student Project Support" },
    { slug:"computer-repairs", name:"Computer Repairs" },
    { slug:"certificate-design-issuance", name:"Certificate Design & Issuance" }
  ];
  const serviceItems = services.status === "fulfilled" && services.value.services?.length
    ? services.value.services : fallbackServices;
  window.stcServices = serviceItems;
  window.stcPortfolio = portfolio.status === "fulfilled" ? portfolio.value.portfolio : [];
  window.stcPosts = posts.status === "fulfilled" ? posts.value.posts : [];
  window.stcGraduateGallery = graduates.status === "fulfilled" ? graduates.value.photos : [];
  renderSTCAnnouncements(window.stcPosts);
  if (typeof renderPageRoute === "function") renderPageRoute();
  if (typeof routePublicPage === "function") routePublicPage();
  const portfolioItems = portfolio.status === "fulfilled" ? portfolio.value.portfolio : [];
  const postItems = posts.status === "fulfilled" ? posts.value.posts : [];
  const servicePresentation = {
    "web-development": { description:"Beautiful, fast, mobile-friendly websites built with modern technology.", features:["Custom websites","E-commerce stores","Landing pages","Maintenance & hosting"] },
    "graphic-design": { description:"Eye-catching designs that elevate your brand and grab attention.", features:["Logo design","Flyers & banners","Brand identity","Social media graphics"] },
    "computer-training": { description:"Practical computer training: MS Office, Web Design, Programming and more.", features:["Basic computing","MS Office Suite","Web Design","Programming basics"] },
    "it-consulting": { description:"Strategic technology guidance for individuals, students and businesses.", features:["Tech strategy","Software recommendations","Network setup","Digital transformation"] },
    "student-projects": { description:"End-to-end project support: development, documentation and defense prep.", features:["System development","Documentation","Slides & defense prep","Source code support"] },
    "computer-repairs": { description:"Fast, reliable repairs to get you back up and running.", features:["Hardware diagnostics","Software fixes","Virus removal","Upgrades"] },
    "certificate-design-issuance": { description:"Professionally designed, personalized certificates for training, SIWES, achievements and organisations, with optional printing-ready digital delivery.", features:["Custom certificate design","Training & SIWES certificates","Personalized names and details","Digital certificate preparation"] }
  };
  const icons = [
    '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="13" rx="2" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M8 21h8m-4-4v4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 2.4 5.6L20 11l-5.6 2.4L12 19l-2.4-5.6L4 11l5.6-2.4L12 3Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m2 9 10-5 10 5-10 5L2 9Zm4 2v5c3.5 3 8.5 3 12 0v-5M22 9v6" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v3m0 12v3M3 12h3m12 0h3M5.6 5.6l2.1 2.1m8.6 8.6 2.1 2.1m0-12.8-2.1 2.1m-8.6 8.6-2.1 2.1" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="1.7"/></svg>',
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 2 4 14h7l-1 8 10-12h-7l1-8Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.7 6.3a5 5 0 0 0-6.6 6.6L3 18l3 3 5.1-5.1a5 5 0 0 0 6.6-6.6L14 13l-3-3 3.7-3.7Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>'
  ];
  $("#serviceGrid").innerHTML = serviceItems.map((item,i) => {
    const slug = item.slug || slugify(item.name);
    const details = servicePresentation[slug] || {};
    const features = details.features || [];
    const description = details.description || item.summary || item.description || "Practical technology solutions designed around your goals.";
    return `<a class="service-card service-link" href="#service/${esc(slug)}">
      <div class="service-icon-box">${icons[i%icons.length]}</div>
      <h3>${esc(item.name || slug.replace(/-/g," "))}</h3>
      <p>${esc(description)}</p>
      ${features.length ? `<ul class="service-features">${features.map(feature=>`<li>${esc(feature)}</li>`).join("")}</ul>` : ""}
      <span class="service-learn">Learn More <span aria-hidden="true">→</span></span>
    </a>`;
  }).join("");
  $("#portfolioGrid").innerHTML = portfolioItems.length ? portfolioItems.map((item,i) => `
    <article class="portfolio-card"><div class="portfolio-art"><span>${i===0?"✚":i===1?"▦":"✦"}</span></div><div class="portfolio-body">
    <small>${esc(item.category || "STC PROJECT")}</small><h3>${esc(item.title)}</h3><p>${esc(item.summary || item.details || "")}</p>
    ${item.url ? `<p><a class="text-arrow" href="${esc(item.url)}" target="_blank" rel="noreferrer">View project ↗</a></p>` : ""}</div></article>`).join("") : `<div class="loading-card">New projects will appear here as they are published.</div>`;
  $("#journalGrid").innerHTML = postItems.length ? postItems.slice(0,3).map(item => `
    <article class="journal-card"><small>${date(item.published_at)} · STC JOURNAL</small><h3>${esc(item.title)}</h3><p>${esc(item.excerpt || "")}</p></article>`).join("") : `<article class="journal-card"><small>COMING SOON</small><h3>Fresh thinking from STC</h3><p>Practical technology notes and project updates will appear here.</p></article>`;
}

const clientTabs = [
  ["overview","◫","Overview"],["projects","▦","My projects"],["quotes","▤","Quotes"],["invoices","◈","Invoices & payments"],["support","✉","Support"],["security","🔐","Account security"],["profile","◎","My profile"]
];
const studentTabs = [
  ["overview","◫","Student overview"],["training","🎓","My training"],["invoices","◈","Fees & payments"],["support","✉","Student support"],["credentials","🏅","ID & certificates"],["security","🔐","Account security"],["profile","◎","My profile"]
];
loadPublic().catch(error => console.error("Unable to load public STC content:", error));

function slugify(value){return String(value||"service").toLowerCase().trim().replace(/&/g,"and").replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");}
function renderServiceRoute(){
 const match=(location.hash||"").match(/^#service\/([^?]+)/);
 if(!match){$("#pageView").classList.add("hidden");$("#publicSite").classList.remove("hidden");$("#siteFooter").classList.remove("hidden");return;}
 const requestedSlug=decodeURIComponent(match[1]).toLowerCase().trim();
 const aliases={"student-projects":"student-project-support","student-project":"student-project-support","computer-repair":"computer-repairs","siwes":"siwes-it-placement","it-placement":"siwes-it-placement","data-analysis":"data-analysis-training","virtual-assistant":"virtual-assistant-training"};
 const slug=aliases[requestedSlug]||requestedSlug;
 const extraServices=[
  {name:"Web Development",slug:"web-development",summary:"Professional website design, development and maintenance."},
  {name:"Graphic Design",slug:"graphic-design",summary:"Brand identity, flyers, banners and digital graphics."},
  {name:"Computer Training",slug:"computer-training",summary:"Practical computer and digital skills training."},
  {name:"IT Consulting",slug:"it-consulting",summary:"Technology guidance and practical IT support."},
  {name:"Student Project Support",slug:"student-project-support",summary:"ND/HND project planning, development and presentation guidance."},
  {name:"Computer Repairs",slug:"computer-repairs",summary:"Computer diagnostics, troubleshooting and maintenance."},
  {name:"Data Analysis Training",slug:"data-analysis-training",summary:"Practical data analysis, spreadsheet skills, reporting and dashboards."},
  {name:"Virtual Assistant Training",slug:"virtual-assistant-training",summary:"Learn remote administrative support, communication, research and productivity tools."},
  {name:"SIWES / IT Placement",slug:"siwes-it-placement",summary:"Structured practical technology exposure and supervised workplace learning."}
 ];
 const items=Array.isArray(window.stcServices)?window.stcServices:[];
 const item=items.find(x=>[slugify(x.slug),slugify(x.name)].some(value=>value===slug||aliases[value]===slug))||extraServices.find(x=>x.slug===slug);
 $("#publicSite").classList.add("hidden");$("#siteFooter").classList.add("hidden");$("#pageView").classList.remove("hidden");
 if(!item){$("#pageView").innerHTML='<section class="service-detail-hero"><div><a class="back-link" href="#page/services">← All services</a><h1>Service not found</h1><p>Choose a service from our services page to explore its details.</p></div></section>';return;}
 const title=String(item.name||slug.replace(/-/g," "));
 const name=esc(title);
 const detailImages={"web-development":"https://images.unsplash.com/photo-1498050108023-c5249f4df085?auto=format&fit=crop&w=1200&q=88","graphic-design":"https://images.unsplash.com/photo-1541701494587-cb58502866ab?auto=format&fit=crop&w=1200&q=88","computer-training":"https://images.unsplash.com/photo-1522202176988-66273c2fd55f?auto=format&fit=crop&w=1200&q=88","it-consulting":"https://images.unsplash.com/photo-1451187580459-43490279c0fa?auto=format&fit=crop&w=1200&q=88","student-project-support":"https://images.unsplash.com/photo-1516321318423-f06f85e504b3?auto=format&fit=crop&w=1200&q=88","computer-repairs":"https://images.unsplash.com/photo-1581092918056-0c4c3acd3789?auto=format&fit=crop&w=1200&q=88","data-analysis-training":"https://images.unsplash.com/photo-1460925895917-afdab827c52f?auto=format&fit=crop&w=1200&q=88","virtual-assistant-training":"https://images.unsplash.com/photo-1521737711867-e3b97375f902?auto=format&fit=crop&w=1200&q=88","siwes-it-placement":"https://images.unsplash.com/photo-1523240795612-9a054b0db644?auto=format&fit=crop&w=1200&q=88"};
 const detailImage=detailImages[slug]||detailImages["it-consulting"];
 const serviceCopy={
  "web-development":{description:"We plan, design and build responsive websites and web applications that help businesses, organisations and individuals establish a strong digital presence.",features:["Business and organisation websites","Landing pages and portfolios","E-commerce and web applications","Responsive design for phones and computers","Domain, hosting and maintenance guidance"],outcomes:["A clear structure that makes information easy to find","A mobile-friendly experience across screen sizes","A solution planned around your goals and audience"]},
  "graphic-design":{description:"We create professional visual materials that help your brand communicate clearly, look consistent and stand out across print and digital platforms.",features:["Logo and brand identity design","Flyers, banners and posters","Social media graphics","Business cards and promotional materials","Presentation and marketing designs"],outcomes:["Consistent colours, typography and visual identity","Designs prepared for digital use or print","Revisions based on the agreed project brief"]},
  "computer-training":{description:"Practical, guided computer lessons for beginners, students and professionals. Learn by doing, with exercises that build confidence using everyday digital tools.",features:["Computer fundamentals and file management","Microsoft Word, Excel and PowerPoint","Internet, email and online collaboration","Web design and introductory programming","Practical assignments and guided support"],outcomes:["Step-by-step instruction at an appropriate level","Hands-on practice instead of theory alone","A learning path matched to your goals"]},
  "it-consulting":{description:"We help individuals and organisations make informed technology decisions, improve their digital workflows and solve practical IT challenges.",features:["Technology assessment and recommendations","Software and productivity-tool guidance","Basic network and device setup guidance","Digital workflow improvement","IT support planning and troubleshooting"],outcomes:["Clear recommendations explained in plain language","Practical options matched to your needs","Guidance on the next steps and implementation"]},
  "student-project-support":{description:"Structured academic technology support for eligible ND and HND students, including project planning, software development guidance, documentation and presentation preparation.",features:["Project topic refinement and planning","System analysis, design and development guidance","Database and application development support","Project documentation and formatting guidance","Presentation slides and defence preparation"],outcomes:["A project scope that is easier to understand and manage","Guidance through development and documentation","Support to prepare for project presentation"]},
  "computer-repairs":{description:"Practical computer troubleshooting and maintenance support to help identify issues, restore performance and keep your devices dependable.",features:["Hardware and software diagnostics","Operating system and application troubleshooting","Malware and unwanted-software checks","Performance upgrades and maintenance","Data backup guidance before repair where possible"],outcomes:["A clear explanation of the identified issue","Repair or maintenance options before work begins","Practical advice to reduce repeat problems"]},
  "data-analysis-training":{description:"Learn how to organise, clean, analyse and present data so that you can turn raw information into useful insights and reports.",features:["Excel and spreadsheet fundamentals","Data cleaning and preparation","Formulas, functions and data organisation","Charts, dashboards and visualisation","Reporting and communicating findings"],outcomes:["Practice with guided, realistic datasets","A step-by-step learning path from basics to reporting","Skills useful for school, office and business tasks"]},
  "virtual-assistant-training":{description:"Build practical remote-work skills for supporting business owners and teams with communication, administration, research and digital productivity tools.",features:["Professional email and calendar management","Internet research and information organisation","Customer communication and support","Task, project and meeting coordination","Productivity tools such as Trello, Asana and CRM platforms"],outcomes:["Practical exercises based on common VA tasks","Professional communication and workflow habits","Guidance on organising and delivering remote support"]},
  "siwes-it-placement":{description:"Stanley Tech Connect welcomes eligible students seeking SIWES or Industrial Training placement. Students gain practical exposure to technology-related tasks, guided learning and workplace habits. Placement availability, duration and requirements are confirmed during application.",features:["Practical exposure to web and digital technologies","Mentorship and guided learning activities","Workplace communication and task management","Exposure to project workflows and documentation","Progress discussions based on placement requirements"],outcomes:["A structured learning experience where placement is available","Guidance from the STC team","An opportunity to build practical and professional skills"]}
 };
 const copy=serviceCopy[slug]||{};
 const description=copy.description||item.description||item.summary||"We work with you to understand your needs, plan a practical solution and provide clear support from enquiry to delivery.";
 const featureList=copy.features||["A solution shaped around your needs","Clear communication and agreed delivery steps","Practical implementation and guidance","Support to help you move forward"];
 const outcomes=copy.outcomes||["A clear understanding of your requirements","A practical plan with defined next steps","Support throughout the agreed scope"];
 const videoByService={
  "web-development":["https://preview.wbm.im/pw/medium/975a8a41cbf33f79374544976661bde5.mp4","https://thumbs.wbm.im/pw/medium/975a8a41cbf33f79374544976661bde5.jpg","Web development and coding"],
  "graphic-design":["https://preview.wbm.im/pw/medium/53ee3736792d37e410fc9b87bb363dac.mp4","https://thumbs.wbm.im/pw/medium/53ee3736792d37e410fc9b87bb363dac.jpg","Digital creativity and connected work"],
  "computer-training":["https://preview.wbm.im/pw/medium/984a7b18bbdc9c4328f8535f51a7996b.mp4","https://thumbs.wbm.im/pw/medium/984a7b18bbdc9c4328f8535f51a7996b.jpg","Practical technology training"],
  "it-consulting":["https://preview.wbm.im/pw/medium/53ee3736792d37e410fc9b87bb363dac.mp4","https://thumbs.wbm.im/pw/medium/53ee3736792d37e410fc9b87bb363dac.jpg","Technology and digital collaboration"],
  "student-project-support":["https://preview.wbm.im/pw/medium/8f368923f47a2b5e9979085cbf952d94.mp4","https://thumbs.wbm.im/pw/medium/8f368923f47a2b5e9979085cbf952d94.jpg","Developers collaborating on a project"],
  "computer-repairs":["https://preview.wbm.im/pw/medium/53ee3736792d37e410fc9b87bb363dac.mp4","https://thumbs.wbm.im/pw/medium/53ee3736792d37e410fc9b87bb363dac.jpg","Technology systems and support"],
  "data-analysis-training":["https://preview.wbm.im/pw/medium/975a8a41cbf33f79374544976661bde5.mp4","https://thumbs.wbm.im/pw/medium/975a8a41cbf33f79374544976661bde5.jpg","Digital tools and data workflows"],
  "virtual-assistant-training":["https://preview.wbm.im/pw/medium/8f368923f47a2b5e9979085cbf952d94.mp4","https://thumbs.wbm.im/pw/medium/8f368923f47a2b5e9979085cbf952d94.jpg","Team collaboration and remote work"],
  "siwes-it-placement":["https://preview.wbm.im/pw/medium/984a7b18bbdc9c4328f8535f51a7996b.mp4","https://thumbs.wbm.im/pw/medium/984a7b18bbdc9c4328f8535f51a7996b.jpg","Mentorship and practical learning"]
 };
 const video=videoByService[slug]||videoByService["it-consulting"];
 const isPlacement=slug==="siwes-it-placement";
 const featureMarkup=featureList.map((point,i)=>'<li><span>✓</span><div><b>'+String(i+1).padStart(2,"0")+'</b><p>'+esc(point)+'</p></div></li>').join("");
 const outcomeMarkup=outcomes.map((point,i)=>'<article><span>0'+(i+1)+'</span><p>'+esc(point)+'</p></article>').join("");
 const placementNotice=isPlacement?'<div class="service-placement-note"><b>SIWES / IT placement application</b><p>This application will ask for your institution, department, current study level and required placement duration. Placement is subject to availability and review.</p></div>':"";
 $("#pageView").innerHTML=
 '<section class="service-detail-hero stc-service-detail-hero"><div class="detail-copy"><a class="back-link" href="#page/services">← All services</a><div class="eyebrow">STANLEY TECH CONNECT · '+(isPlacement?"STUDENT OPPORTUNITIES":"OUR SERVICES")+'</div><h1>'+name+'<br><em>made purposeful.</em></h1><p>'+esc(item.summary||description)+'</p><div class="hero-buttons"><a class="btn btn-primary btn-large" href="#serviceApplication">Apply for this service ↗</a><a class="btn btn-outline btn-large" href="#page/services">Explore other services</a></div></div><div class="detail-art stc-service-detail-art" style="--service-image:url('+detailImage+')"><div class="stc-service-image-caption"><span>STANLEY TECH CONNECT</span><b>'+name+'</b><small>LEARN • BUILD • CREATE • CONNECT</small></div></div></section>'+
 '<section class="stc-service-video-section"><div class="stc-service-section-heading"><span class="eyebrow">SEE WHAT IT INVOLVES</span><h2>Explore '+name+'</h2><p>Watch this short video preview, then explore the service details below.</p></div><div class="stc-service-video-frame"><video id="serviceDetailVideo" controls autoplay muted loop playsinline preload="metadata" poster="'+video[1]+'" aria-label="'+esc(video[2])+'"><source src="'+video[0]+'" type="video/mp4">Your browser does not support HTML video. <a href="'+video[0]+'" target="_blank" rel="noopener noreferrer">Open the video directly</a>.</video><div class="stc-service-video-hint">Video starts muted where browser autoplay is allowed. Use the player controls to unmute or pause.</div></div></section>'+
 '<section class="stc-service-detail-content"><div class="stc-service-detail-intro"><span class="eyebrow">ABOUT THIS SERVICE</span><h2>Practical support.<br><em>Clear outcomes.</em></h2><p>'+esc(description)+'</p>'+placementNotice+'</div><div class="stc-service-detail-features"><span class="eyebrow">WHAT’S INCLUDED</span><h2>How we can help</h2><ul>'+featureMarkup+'</ul></div></section>'+
 '<section class="stc-service-outcomes"><div class="stc-service-section-heading"><span class="eyebrow">THE STC APPROACH</span><h2>What you can expect</h2></div><div class="stc-service-outcome-grid">'+outcomeMarkup+'</div></section>'+
 '<section id="serviceApplication" class="stc-service-application"><div class="stc-service-section-heading"><span class="eyebrow">SERVICE APPLICATION</span><h2>Apply for '+name+'</h2><p>Complete the form below. The service you selected is already attached to your application.</p></div><form id="serviceApplicationForm" class="stc-service-application-form"><div class="stc-service-application-grid"><label>Full name<input name="name" required maxlength="120" autocomplete="name"></label><label>Email address<input name="email" type="email" required maxlength="254" autocomplete="email"></label><label>Phone number<input name="phone" maxlength="40" autocomplete="tel"></label>'+(isPlacement?'<label>Institution<input name="institution" required maxlength="180"></label><label>Department / Course of study<input name="department" required maxlength="160"></label><label>Current study level<input name="study_level" required maxlength="80" placeholder="e.g. ND II, HND I"></label><label>Required placement duration<input name="placement_duration" required maxlength="80" placeholder="e.g. 3 months or 6 months"></label><label class="stc-service-application-wide">School placement requirements (optional)<textarea name="school_requirements" rows="3" maxlength="1500"></textarea></label>':'')+'<label class="stc-service-application-wide">'+(isPlacement?'Additional information':'Tell us what you need')+'<textarea name="message" required rows="5" maxlength="4000"></textarea></label></div><div class="stc-service-application-actions"><button class="btn btn-primary btn-large" type="submit">Submit application ↗</button><p id="serviceApplicationStatus" role="status" aria-live="polite"></p></div></form></section><section class="detail-cta stc-service-detail-cta"><div><div class="eyebrow">LET’S GET STARTED</div><h2>Ready to take<br><em>the next step?</em></h2><p>Apply directly for this service using the form above.</p></div><a class="btn btn-outline btn-large" href="#page/services">Explore other services</a></section>';
 const applicationForm=$("#serviceApplicationForm");
 if(applicationForm) applicationForm.addEventListener("submit",async event=>{
  event.preventDefault();const data=Object.fromEntries(new FormData(applicationForm).entries());
  const status=$("#serviceApplicationStatus"),button=applicationForm.querySelector('[type="submit"]');
  const extra=isPlacement?["Institution: "+data.institution,"Department / Course: "+data.department,"Current study level: "+data.study_level,"Required placement duration: "+data.placement_duration,"School placement requirements: "+(data.school_requirements||"Not provided")]:[];
  const message=[data.message,...extra].filter(Boolean).join("\\n\\n");
  button.disabled=true;status.textContent="Submitting your application…";status.classList.remove("is-error");
  try{const result=await api("/api/enquiries",{method:"POST",body:JSON.stringify({name:data.name,email:data.email,phone:data.phone||"",service:title,subject:"Service application: "+title,message})});status.textContent=(result.message||"Your application has been submitted.")+(result.reference?" Reference: "+result.reference:"");applicationForm.reset();}
  catch(error){status.textContent=error.message;status.classList.add("is-error");}
  finally{button.disabled=false;}
 });
 const player=$("#serviceDetailVideo");
 if(player){player.muted=true;const attempt=player.play();if(attempt&&typeof attempt.catch==="function")attempt.catch(()=>{});}
 window.scrollTo({top:0,behavior:"instant"});
}
function renderPageRoute(){
 const currentHash=location.hash||"";
 if(currentHash.startsWith("#account/")||currentHash==="#dashboard"||currentHash.startsWith("#dashboard/")) return;
 const m=currentHash.match(/^#page\/([^?]+)/);
 if(!m){
  renderServiceRoute();
  if(!location.hash||location.hash==="#home") requestAnimationFrame(()=>document.querySelector("#home")?.scrollIntoView({behavior:"instant",block:"start"}));
  return;
 }
 const page=decodeURIComponent(m[1]).toLowerCase();
 const services=window.stcServices||[];
 const catalogue=services.length?services:[
 {name:"Web Development",summary:"Professional website design & development",description:"Custom websites, e-commerce platforms, landing pages and ongoing website maintenance."},
 {name:"Graphic Design",summary:"Logos, flyers, branding & social media",description:"Creative visual designs that communicate your brand clearly and consistently."},
 {name:"Computer Training",summary:"Practical computer and digital skills",description:"Basic computing, Microsoft Office, web design and programming fundamentals."},
 {name:"IT Consulting",summary:"Technology guidance for people and businesses",description:"Tech strategy, software recommendations, network setup and digital transformation."},
 {name:"Student Project Support",summary:"ND/HND project guidance and development",description:"System development, documentation, presentation slides and project defence preparation."},
 {name:"Computer Repairs",summary:"Reliable computer troubleshooting and maintenance",description:"Hardware diagnostics, software fixes, virus removal and system upgrades."}];
 const courses=[["Basic Computer Training","4 weeks","Computer fundamentals, file management, internet use and everyday digital confidence."],["Microsoft Office Suite","6 weeks","Practical skills in Word, Excel, PowerPoint and productive office workflows."],["Web Development","12 weeks","Learn HTML, CSS, JavaScript and the foundations of building websites."],["Programming Basics","8 weeks","Build logical thinking and understand programming concepts through practice."],["Graphic Design","8 weeks","Explore design principles and create useful visual communication materials."],["Digital Skills / ICT","6 weeks","Develop confidence with essential digital tools and modern work practices."],["Data Analysis","8 weeks","Learn spreadsheets, data cleaning, analysis, dashboards and practical reporting using industry-relevant tools."],["Virtual Assistant Training","6 weeks","Build practical remote-work skills in email and calendar management, research, communication, task coordination and digital productivity."]];
 const head=(eyebrow,title,subtitle)=>'<header class="route-hero"><div class="eyebrow">'+eyebrow+'</div><h1>'+title+'</h1><p>'+subtitle+'</p></header>';
 const block=(html,cls="")=>'<section class="route-section '+cls+'">'+html+'</section>';
 const action=(title,copy,label)=>'<section class="route-cta"><h2>'+title+'</h2><p>'+copy+'</p><a class="btn btn-primary btn-large" href="#page/contact">'+label+' ↗</a></section>';
 const cards=catalogue.map((x,i)=>'<a class="service-card" href="#service/'+esc(x.slug||slugify(x.name))+'"><span class="service-index">0'+(i+1)+' / STC</span><h3>'+esc(x.name)+'</h3><p>'+esc(x.summary||x.description||"Practical technology solutions designed around your goals.")+'</p><span class="service-more">Explore service ↗</span></a>').join("");
 const pages={
 about:()=>{
 const team=[
 {name:"Vincent Stanley Azubuike",role:"Founder & Lead Instructor / CEO",img:"founder-ceo.png",initial:"V",bio:"Vincent founded Stanley Tech Connect with a single mission — to make modern technology skills accessible to every student, professional and business in his community and beyond. With years of hands-on experience in software development, IT consulting and academic project supervision, he leads the team's technical direction and personally mentors hundreds of students through web development, programming and project defense success. He also earned recognition for presenting his Automated Cataloguing System project for the Federal Polytechnic Ugep Library, a practical solution built to improve catalog access and academic resource management.",skills:["Full-Stack Development","IT Consulting","Project Supervision","Mentorship","Business Strategy","Library Systems"],gallery:["award-1.png","award-2.png","founder-coding.png","founder-portrait.png","founder-studio-1.png","founder-studio-2.png","founder-studio-3.png"]},
 {name:"Ugobo Patrick",role:"Tech Builder",img:"team-patrick.png",initial:"U",bio:"Patrick is a driven tech builder with a passion for creating impactful digital solutions. He brings strong problem-solving skills and a collaborative mindset to every project, helping the team deliver quality results for clients and students alike.",skills:["Software Development","Problem Solving","Team Collaboration","Tech Strategy"],gallery:[]},
 {name:"Vincent Favour Azubuike",role:"Tech Builder",img:"team-favour.png",initial:"V",bio:"Favour combines her background in healthcare with a growing passion for technology. She brings a unique perspective to the team, bridging the gap between tech solutions and real-world community impact. Her attention to detail and dedication make her a valuable asset to every project.",skills:["Tech & Healthcare","Community Impact","Attention to Detail","Project Support"],gallery:[]},
 {name:"Stanley Vincent",role:"Web Development Tutor",img:"team-webdev.png",initial:"S",bio:"Stanley leads our web development training programs, guiding students from fundamentals like HTML, CSS and JavaScript all the way through modern frameworks like React. He's known for breaking down complex topics into simple, practical lessons that students can apply on real projects from day one.",skills:["HTML & CSS","JavaScript","React","Responsive Design","Curriculum Design"],gallery:["training-lab.png","holographic-tech.png","flyer-project-defense.png"]},
 {name:"Stanley Azubuike",role:"Graphic Design Lead",img:"team-graphics.png",initial:"S",bio:"Stanley heads our creative studio — designing logos, brand identities, flyers and marketing collateral for clients across industries. He combines a sharp eye for visual storytelling with technical mastery of industry-standard design tools.",skills:["Brand Identity","Logo Design","Adobe Photoshop","Illustrator","Print & Digital"],gallery:["flyer-new-approach.png","flyer-project-defense.png"]},
 {name:"Nezziah Stanley",role:"Student Support Coordinator",img:"team-nezziah.jpg",initial:"N",bio:"Nezziah is the friendly first point of contact for every student who joins our programs. She handles registrations, schedules, course inquiries and ensures every learner has the support they need to succeed — from enrollment to graduation.",skills:["Student Onboarding","Course Coordination","Customer Support","Community Building"],gallery:[]},
 {name:"Akomaye Daniel Elijah",role:"Tech Builder",img:"team-daniel.png",initial:"A",bio:"Daniel is a talented and ambitious tech builder who brings energy and creativity to the team. With a sharp eye for detail and a commitment to continuous learning, he contributes to building innovative solutions and supporting the team's mission of empowering others through technology.",skills:["Software Development","Creative Problem Solving","Innovation","Team Support"],gallery:[]}
 ];
 window.stcAboutTeam=team;
 const values=[
 ["✦","Innovation","We embrace new ideas and modern tools."],
 ["◈","Professionalism","Reliable, ethical and quality-driven service."],
 ["✧","Creativity","Fresh thinking that solves real problems."],
 ["♡","Reliability","We deliver on our promises, on time."]
 ];
 return head("ABOUT STANLEY TECH CONNECT","Empowering people with technology","Helping individuals, students and businesses grow using modern digital solutions.")+
 '<section class="lovable-about-story"><div class="lovable-about-container lovable-about-story-grid"><div class="lovable-about-story-photo"><span></span><img src="/assets/founder-coding.png" alt="Stanley Tech Connect founder working in the tech lab" loading="lazy"></div><div class="lovable-about-story-copy"><span class="lovable-about-eyebrow">OUR STORY</span><h2>Built to make tech <em>accessible to everyone</em></h2><p>Stanley Tech Connect was founded to bridge the gap between people and modern technology. We believe everyone deserves access to high-quality digital skills and trustworthy tech services — whether you\'re a student, a startup or an established business.</p><p>Today we serve clients across web development, design, training, IT consulting and project support — all driven by a single goal: helping you grow.</p></div></div></section>'+
 '<section class="lovable-about-founder"><div class="lovable-about-container"><div class="lovable-about-heading"><span class="lovable-about-eyebrow">MEET THE FOUNDER</span><h2>The vision behind Stanley Tech Connect</h2></div><div class="lovable-about-founder-grid"><div class="lovable-about-founder-photo"><span></span><img src="/assets/founder-ceo.png" alt="Vincent Stanley Azubuike — Founder and CEO of Stanley Tech Connect" loading="lazy"></div><div class="lovable-about-founder-copy"><span class="lovable-about-pill">FOUNDER & CEO</span><h3>Vincent Stanley Azubuike</h3><strong>Lead Instructor • Tech Educator • Entrepreneur</strong><div class="lovable-about-prose"><p>Vincent founded Stanley Tech Connect with a clear belief: <b>technology should empower everyone, not just a privileged few</b>. Growing up in Cross River State, he saw first-hand how limited access to quality tech education held back bright, ambitious students from reaching their full potential.</p><p>After years in software development and IT consulting, he built Stanley Tech Connect into a hub where students learn by doing — from writing their first line of code to defending their final-year projects with confidence. Today, hundreds of students and dozens of businesses across Nigeria trust him and his team for training, web development, design and project support.</p><p>When he\'s not teaching, Vincent is mentoring upcoming developers, supervising student research projects, and building digital products that solve real local problems.</p></div><div class="lovable-about-highlights"><div><span>♧</span><b>Practical technology education</b></div><div><span>🏆</span><b>Digital solutions for real needs</b></div><div><span>✦</span><b>Student and business support</b></div></div><div class="lovable-about-actions"><a class="btn btn-primary" href="#page/contact">Get in Touch ↗</a><a class="btn btn-outline-light" href="https://wa.me/2347041145338" target="_blank" rel="noreferrer">Message on WhatsApp</a></div></div></div></div></section>'+
 '<section class="lovable-about-awards"><div class="lovable-about-container"><div class="lovable-about-heading"><span class="lovable-about-eyebrow">RECOGNITION & ACHIEVEMENT</span><h2>Award-winning project presentation</h2><p>Vincent Stanley Azubuike earned recognition for presenting his <b>Automated Cataloguing System</b> for the Federal Polytechnic Ugep Library — a practical academic project designed to modernize catalog access, improve resource discovery and strengthen library operations.</p></div><div class="lovable-about-award-grid">'+["award-1.png","award-2.png","award-3.png","award-4.png"].map((img,i)=>'<figure><img src="/assets/'+img+'" alt="'+["Vincent receiving award materials during project presentation","Vincent being presented with award after the exhibition","Handshake moment after Vincent\'s project presentation","Vincent with presentation award package at the exhibition venue"][i]+'" loading="lazy"></figure>').join("")+'</div></div></section>'+
 '<section class="lovable-about-mission"><div class="lovable-about-container lovable-about-mission-grid"><article><span>◎</span><h3>Our Mission</h3><p>To empower people with technology skills and digital solutions that unlock new opportunities, careers and businesses.</p></article><article><span>◉</span><h3>Our Vision</h3><p>To become a trusted technology hub known for innovation, quality training and digital transformation across Africa.</p></article></div></section>'+
 '<section class="lovable-about-values"><div class="lovable-about-container"><div class="lovable-about-heading"><span class="lovable-about-eyebrow">OUR VALUES</span><h2>What guides our work</h2></div><div class="lovable-about-values-grid">'+values.map(x=>'<article><span>'+x[0]+'</span><h3>'+x[1]+'</h3><p>'+x[2]+'</p></article>').join("")+'</div></div></section>'+
 '<section class="lovable-about-team"><div class="lovable-about-container"><div class="lovable-about-heading"><span class="lovable-about-eyebrow">OUR TEAM</span><h2>Meet the people behind it</h2><p>Click any team member to learn more about them.</p></div><div class="lovable-about-team-grid">'+team.map((m,i)=>'<button type="button" class="lovable-about-team-card" data-about-member="'+i+'" aria-label="View profile of '+esc(m.name)+', '+esc(m.role)+'"><span class="lovable-about-team-image"><img src="/assets/'+m.img+'" alt="'+esc(m.name)+'" loading="lazy"><span class="lovable-about-view">View Profile →</span></span><b>'+esc(m.name)+'</b><small>'+esc(m.role)+'</small></button>').join("")+'</div></div></section>'+
 '<div id="aboutTeamModal" class="lovable-about-modal hidden" role="dialog" aria-modal="true" aria-label="Team member profile"><div class="lovable-about-modal-panel"><button type="button" id="aboutTeamClose" class="lovable-about-modal-close" aria-label="Close profile">×</button><div id="aboutTeamModalContent"></div></div></div>';
 }, services:()=>{
 const serviceVisuals=[
  {category:"Digital",image:"https://images.unsplash.com/photo-1498050108023-c5249f4df085?auto=format&fit=crop&w=1000&q=85",tag:"01 · DIGITAL PRESENCE",features:["Custom websites","E-commerce stores","Landing pages","Website maintenance"]},
  {category:"Creative",image:"https://images.unsplash.com/photo-1541701494587-cb58502866ab?auto=format&fit=crop&w=1000&q=85",tag:"02 · BRAND EXPERIENCE",features:["Logo design","Flyers & banners","Brand identity","Social media graphics"]},
  {category:"Learning",image:"https://images.unsplash.com/photo-1522202176988-66273c2fd55f?auto=format&fit=crop&w=1000&q=85",tag:"03 · SKILLS & GROWTH",features:["Basic computing","Microsoft Office","Web development","Programming basics"]},
  {category:"Business",image:"https://images.unsplash.com/photo-1451187580459-43490279c0fa?auto=format&fit=crop&w=1000&q=85",tag:"04 · SMARTER TECHNOLOGY",features:["Tech strategy","Software guidance","Network setup","Digital transformation"]},
  {category:"Learning",image:"https://images.unsplash.com/photo-1516321318423-f06f85e504b3?auto=format&fit=crop&w=1000&q=85",tag:"05 · PROJECT DEVELOPMENT",features:["System development","Documentation","Presentation slides","Defence preparation"]},
  {category:"Support",image:"https://images.unsplash.com/photo-1581092918056-0c4c3acd3789?auto=format&fit=crop&w=1000&q=85",tag:"06 · TECHNICAL SUPPORT",features:["Hardware diagnostics","Software troubleshooting","System security","Upgrades & maintenance"]}
 ];
 const descriptions={
  "Web Development":"Beautiful, fast, mobile-friendly websites built to help your organisation grow and convert visitors into customers.",
  "Graphic Design":"Distinctive visual identities and marketing designs that make your brand recognisable and memorable.",
  "Computer Training":"Practical, instructor-guided digital skills training for beginners, students and working professionals.",
  "IT Consulting":"Clear technology advice and implementation support to help individuals and organisations work smarter.",
  "Student Project Support":"Structured guidance for ND/HND projects, from selecting a practical idea to development and presentation.",
  "Computer Repairs":"Dependable computer diagnostics, troubleshooting and maintenance to keep your devices working.",
  "Data Analysis Training":"Practical training in spreadsheet analysis, data cleaning, visualisation, dashboards and reporting.",
  "Virtual Assistant Training":"Practical remote-work training covering email, calendars, research, customer support and task management.",
  "SIWES / IT Placement":"We welcome eligible students seeking SIWES or Industrial Training placement to gain practical exposure, mentorship and workplace experience."
 };
 const extendedCatalogue=[...catalogue,...[{name:"Data Analysis Training",slug:"data-analysis-training",summary:"Practical data analysis, spreadsheet skills, reporting and dashboards."},{name:"Virtual Assistant Training",slug:"virtual-assistant-training",summary:"Learn remote administrative support, communication, research and productivity tools."},{name:"SIWES / IT Placement",slug:"siwes-it-placement",summary:"Structured practical technology exposure and supervised workplace learning for eligible students."}].filter(extra=>!catalogue.some(item=>slugify(item.name)===extra.slug))];
 const serviceCards=extendedCatalogue.map((x,i)=>{
  const visual=serviceVisuals[i%serviceVisuals.length];
  const title=esc(x.name);
  const slug=esc(x.slug||slugify(x.name));
  const summary=esc(x.summary||descriptions[x.name]||x.description||"Practical technology solutions designed around your goals.");
  const points=visual.features.map(f=>'<li><span>✓</span>'+f+'</li>').join("");
  return '<article class="stc-service-card" data-category="'+visual.category+'" data-service-search="'+(title+" "+summary+" "+visual.features.join(" ")).toLowerCase()+'"><a class="stc-service-image" href="#service/'+slug+'" aria-label="Explore '+title+'"><img src="'+visual.image+'" alt="'+title+' service at Stanley Tech Connect" loading="lazy"><span>'+visual.tag+'</span><b>↗</b></a><div class="stc-service-card-body"><div class="stc-service-card-top"><span class="stc-service-number">0'+(i+1)+'</span><span class="stc-service-category">'+visual.category+'</span></div><h3>'+title+'</h3><p>'+summary+'</p><ul>'+points+'</ul><a class="stc-service-link" href="#service/'+slug+'">Explore service <span>↗</span></a></div></article>';
 }).join("");
 return head("OUR SERVICES","Solutions tailored for you","From websites and design to training and IT consulting — we have you covered.")+
 block('<div class="stc-services-intro"><div><span class="eyebrow">WHAT WE DO</span><h2>Technology that moves<br><em>your ideas forward.</em></h2></div><p>Whether you are building a brand, improving your operations, learning a new skill or solving a technical challenge, STC brings practical expertise and personal support to every step.</p></div><div class="stc-services-toolbar"><div class="stc-service-filters">'+["All","Digital","Creative","Learning","Business","Support"].map((x,i)=>'<button class="filter-chip '+(i===0?'active':'')+'" data-filter="'+x+'">'+x+'</button>').join("")+'</div><label class="stc-service-search"><span>⌕</span><input id="serviceSearch" type="search" placeholder="Search our services..." aria-label="Search services"></label></div><div class="stc-services-grid">'+serviceCards+'</div><p class="stc-services-empty hidden" id="servicesEmpty">No services match that search. Try another keyword or category.</p>')+
 block('<div class="stc-services-process-heading"><span class="eyebrow">HOW WE WORK</span><h2>A clear path from idea<br><em>to real results.</em></h2><p>We keep the process simple, collaborative and focused on what you need.</p></div><div class="stc-services-process-grid"><article><b>01</b><span>◉</span><h3>Discover</h3><p>We listen, ask the right questions and understand your goals, audience and challenges.</p></article><article><b>02</b><span>⌘</span><h3>Plan & Create</h3><p>We recommend the right approach, agree on the scope and build a solution around you.</p></article><article><b>03</b><span>↗</span><h3>Deliver & Support</h3><p>We share the outcome, guide you through it and help you take the next step with confidence.</p></article></div>','soft-section')+
 block('<div class="stc-services-why"><div><span class="eyebrow">THE STC DIFFERENCE</span><h2>More than a service.<br><em>A technology partner.</em></h2><p>We combine practical skills, clear communication and a people-first approach to make technology easier to use and more valuable to your work.</p><a class="btn btn-primary" href="#page/about">Get to know STC ↗</a></div><div class="stc-services-benefits"><div><b>✦</b><span><strong>Practical solutions</strong><small>Built around real needs, not unnecessary complexity.</small></span></div><div><b>◎</b><span><strong>Personal support</strong><small>Clear guidance and communication from start to finish.</small></span></div><div><b>◈</b><span><strong>Modern approach</strong><small>Thoughtful use of current tools and technology.</small></span></div><div><b>✓</b><span><strong>Quality focused</strong><small>Careful attention to detail and reliable delivery.</small></span></div></div></div>')+
 block('<div class="stc-services-faq"><div class="stc-services-process-heading"><span class="eyebrow">QUICK ANSWERS</span><h2>Frequently asked<br><em>questions.</em></h2></div><div class="stc-services-faq-list"><details><summary>How do I get started with a service?<span>＋</span></summary><p>Choose the service that fits your needs and select “Request a Quote”. Tell us a little about your goals and our team will follow up to discuss the next steps.</p></details><details><summary>Can I request a customised solution?<span>＋</span></summary><p>Yes. We can tailor our approach to your organisation, project requirements, learning goals and budget.</p></details><details><summary>Do you provide support after delivery?<span>＋</span></summary><p>Yes. Support and maintenance options can be discussed based on the service and scope of your project.</p></details><details><summary>Can I combine more than one service?<span>＋</span></summary><p>Absolutely. For example, a business may need a website, branding and staff training. Tell us what you have in mind and we can plan it together.</p></details></div></div>')+
 '<section class="route-cta route-cta-centered"><h2>Have a project in mind?</h2><p>Tell us what you need — we’ll respond with a tailored plan and quote.</p><a class="btn btn-primary btn-large" href="#page/contact">Request a Quote ↗</a></section>';
},
 portfolio:()=>head("PORTFOLIO","A look at our work","Websites, graphic designs, student projects and training moments — explore what we’ve delivered.")+
 block('<div class="stc-portfolio-intro"><div><span class="eyebrow">OUR SELECTED WORK</span><h2>Ideas transformed into<br><em>digital experiences.</em></h2></div><p>Explore a selection of creative work, practical training moments and technology projects from Stanley Tech Connect.</p></div><div class="portfolio-filters">'+["All","Web Design","Graphics","Training","Projects"].map((x,i)=>'<button class="filter-chip '+(i===0?'active':'')+'" data-filter="'+x+'">'+x+'</button>').join("")+'</div><label class="stc-portfolio-search">⌕ <input id="portfolioSearch" type="search" placeholder="Search projects..." aria-label="Search portfolio"></label><div class="portfolio-showcase">'+[["Real Estate Website","Web Design","🏠","A responsive website experience designed to present property listings."],["Project Defense Flyer","Graphics","🎓","Promotional flyer for our student project defense support service."],["Coding Bootcamp","Training","💻","Live coding session at our fully-equipped Stanley Tech Connect training lab."],["Hospital Mgmt System","Projects","🏥","A digital hospital management solution concept."],["E-commerce Store","Web Design","🛒","An online shopping experience with product discovery and a clear purchase journey."],["New Approach Brochure","Graphics","📰","Marketing brochure showcasing our project assistance approach."],["Hands-on Programming Class","Training","👨‍💻","One-on-one mentoring with our lead instructor in the tech lab."],["Automated Cataloguing System","Projects","📚","A library management and cataloguing project developed for Federal Polytechnic Ugep to improve academic resource access and catalog operations."],["Portfolio Landing","Web Design","🌐","A modern portfolio landing page concept."],["Tech Visualization","Graphics","✨","Custom tech visualization graphic for branding use."],["Federal Polytechnic Ugep Library UI","Projects","🗂️","Interface preview of the Automated Cataloguing System built for the Federal Polytechnic Ugep Library."],["Logo Pack — Tech Co.","Graphics","🎨","A collection of visual identity concepts and logo designs."]].map((x,i)=>{const image=["https://images.unsplash.com/photo-1486406146926-c627a92ad1ab?auto=format&fit=crop&w=1100&q=85","flyer-project-defense.png","training-lab.png","https://images.unsplash.com/photo-1576091160399-112ba8d25d1d?auto=format&fit=crop&w=1100&q=85","https://images.unsplash.com/photo-1556742049-0cfed4f6a45d?auto=format&fit=crop&w=1100&q=85","flyer-new-approach.png","founder-coding.png","project-library.png","https://images.unsplash.com/photo-1460925895917-afdab827c52f?auto=format&fit=crop&w=1100&q=85","holographic-tech.png","project-library.png","https://images.unsplash.com/photo-1634942536790-2534db4a7e7b?auto=format&fit=crop&w=1100&q=85"][i];const imageUrl=(image.indexOf("https://")===0||image.indexOf("http://")===0)?image:"/assets/"+image;return '<button class="portfolio-tile tile-'+(i%6)+'" style="background-image:linear-gradient(0deg,rgba(3,15,36,.92),rgba(3,15,36,.08) 78%),url(&quot;'+esc(imageUrl)+'&quot;)" data-category="'+x[1]+'" data-title="'+esc(x[0])+'" data-description="'+esc(x[3])+'"><span class="portfolio-emoji">'+x[2]+'</span><span class="portfolio-meta">'+x[1]+'</span><b>'+x[0]+'</b></button>';}).join("")+'</div><div class="portfolio-modal hidden" id="portfolioModal" role="dialog" aria-modal="true"><button class="modal-close" id="closePortfolioModal">×</button><span class="eyebrow" id="modalCategory"></span><h2 id="modalTitle"></h2><p id="modalDescription"></p></div>')+
 action("Have a project of your own?","Let’s turn your idea into something useful and memorable.","Start a Project"),
 training:()=>head("TRAINING PROGRAMS","Learn the skills the future needs","Practical, hands-on courses for every level — taught by experienced instructors.")+
 block('<div class="stc-training-hero"><img src="https://images.unsplash.com/photo-1523240795612-9a054b0db644?auto=format&fit=crop&w=1300&q=85" alt="Students learning together" loading="lazy"><div><span class="eyebrow">LEARN BY DOING</span><h2>Practical skills.<br><em>Real opportunities.</em></h2><p>Build confidence through guided, hands-on learning, practical assignments and supportive instruction.</p></div></div><div class="page-heading"><span class="eyebrow">OUR COURSES</span><h2>What you can learn</h2><p>Choose a course below and submit your interest. To complete enrolment and receive your STC Student ID, create a Student / Trainee account in the workspace.</p></div><div class="training-feature"><img src="/assets/training-lab.png" alt="Stanley Tech Connect practical training lab" loading="lazy"><div><span class="eyebrow">LEARN BY DOING</span><h2>Practical skills. Real projects.</h2><p>Build confidence through guided, hands-on learning in a supportive technology environment.</p></div></div><div class="stc-training-benefit-grid"><article><b>01</b><h3>Hands-on learning</h3><p>Practice with guided exercises and real-world tasks.</p></article><article><b>02</b><h3>Supportive guidance</h3><p>Ask questions and get help as you build your skills.</p></article><article><b>03</b><h3>Project-based practice</h3><p>Apply what you learn through practical assignments.</p></article></div><div class="stc-placement-callout"><div><span class="eyebrow">STUDENTS & GRADUATES</span><h2>SIWES &amp; IT placement opportunities</h2><p>Stanley Tech Connect welcomes eligible students seeking Students Industrial Work Experience Scheme (SIWES) or Industrial Training (IT) placement. Get practical exposure, guided learning and an opportunity to develop workplace-ready technology skills. Placement availability, duration and requirements are discussed during application.</p><a class="btn btn-primary" href="#trainingApplyForm">Apply for placement ↗</a></div><div class="stc-placement-points"><span>✓ Practical exposure</span><span>✓ Mentorship and guidance</span><span>✓ Technology-focused learning</span><span>✓ Student-friendly environment</span></div></div><div class="course-grid">'+courses.map((c,i)=>'<article class="course-card"><div class="course-icon">'+["▣","▤","⌘","{ }","✎","◎","▥","✉"][i]+'</div><div><h3>'+c[0]+'</h3><p>'+c[1]+' · Beginner friendly</p><small>'+c[2]+'</small></div></article>').join("")+'</div>')+
 block('<div class="page-heading"><span class="eyebrow">REGISTER NOW</span><h2>Register for Training</h2><p>Fill in the form to send your application directly to the STC team. You can complete your student enrolment in the secure workspace.</p></div><form id="trainingApplyForm" class="route-form"><div class="form-grid"><label>Full Name *<input name="name" required minlength="2" placeholder="John Doe"></label><label>Phone / WhatsApp *<input name="phone" required minlength="7" placeholder="08012345678"></label></div><label>Email Address *<input name="email" type="email" required placeholder="you@example.com"></label><div class="form-grid"><label>Course / Programme Interested In *<select name="course" required><option value="">Choose a course or placement</option><option>SIWES / Industrial Training (IT) Placement</option>'+courses.map(c=>'<option>'+c[0]+'</option>').join("")+'</select></label><label>Preferred Start Date *<input name="startDate" type="date" required></label></div><fieldset><legend>Mode of Training *</legend><label class="radio-option"><input type="radio" name="mode" value="Physical Class" checked> Physical Class</label><label class="radio-option"><input type="radio" name="mode" value="Online Class"> Online Class</label></fieldset><div class="form-grid"><label>School / Institution<input name="institution" placeholder="Your school or institution"></label><label>Course of Study / Department<input name="study" placeholder="e.g. Computer Science"></label></div><div class="form-grid"><label>Placement Duration (if applicable)<input name="duration" placeholder="e.g. 3 months / 6 months"></label><label>Current Level (if applicable)<input name="level" placeholder="e.g. ND II / HND I"></label></div><label>Additional Message / Questions<textarea name="message" rows="4" placeholder="For SIWES/IT, include your school requirements or placement letter details if available."></textarea></label><button class="btn btn-primary btn-large" type="submit">Apply Now ↗</button><p class="form-note">Your application will be submitted securely to STC. Our team will contact you using the details you provide.</p><p id="trainingStatus" class="form-status"></p></form>','soft-section')+
 action("Ready to start learning?","Contact us with the course you are interested in and your preferred learning mode.","Enquire about training"),
 contact:()=>head("CONTACT","Let’s talk about your project","Reach out via the form, WhatsApp, phone or email — we typically respond within hours.")+
 block('<div class="stc-contact-intro"><div><span class="eyebrow">WE’RE HERE TO HELP</span><h2>Let’s make your<br><em>next idea happen.</em></h2><p>Have a question, a project idea or need help choosing the right service? Our team is happy to assist.</p></div><img src="https://images.unsplash.com/photo-1521737711867-e3b97375f902?auto=format&fit=crop&w=1200&q=85" alt="Team collaborating on a project" loading="lazy"></div><div class="contact-layout"><div class="contact-details"><a class="contact-info-card" href="tel:+2347041145338"><span>☎</span><div><small>CALL US</small><b>07041145338</b></div></a><a class="contact-info-card" href="mailto:stanleytechconnect@gmail.com"><span>✉</span><div><small>EMAIL</small><b>stanleytechconnect@gmail.com</b></div></a><div class="contact-info-card"><span>⌖</span><div><small>HEAD OFFICE</small><b>No. 17 Hon. Dr. Alex Egbona Road, Agbara Ekureku, Abi Local Government Area, Cross River State</b></div></div><div class="contact-info-card"><span>⌖</span><div><small>BRANCH OFFICE</small><b>John Ifere Street, Ntankpo Close, Federal Polytechnic Ugep, Cross River State</b></div></div><a class="whatsapp-card" href="https://wa.me/2347041145338" target="_blank">◉ <span><b>Chat on WhatsApp</b><small>Fastest way to reach us</small></span></a><div class="social-card"><b>Follow Us</b><div><a href="https://www.instagram.com/stanleytechconnect" target="_blank">Instagram</a><a href="mailto:stanleytechconnect@gmail.com">Email</a></div></div></div><form id="stcContactRouteForm" class="route-form" method="post" action="/api/enquiries"><h2>Send us a message</h2><input type="hidden" name="service" value="General enquiry"><p>All fields marked with * are required.</p><div class="form-grid"><label>Full Name *<input name="name" required placeholder="Your name"></label><label>Email *<input name="email" type="email" required placeholder="you@example.com"></label></div><div class="form-grid"><label>Phone *<input name="phone" type="tel" required placeholder="08012345678"></label><label>Subject *<input name="subject" required placeholder="What is it about?"></label></div><label>Message *<textarea name="message" required minlength="5" rows="5" placeholder="Tell us a bit about your needs..."></textarea></label><button class="btn btn-primary btn-large" type="submit">Send Message ↗</button><p class="form-note">Your message will be submitted securely to the STC team.</p><p id="contactRouteStatus" class="form-status"></p></form></div>')+
 '<section class="route-section map-section"><div class="stc-map-heading"><div><span class="eyebrow">FIND STANLEY TECH CONNECT</span><h2>Visit either of our offices</h2><p>Choose an office to view its location and get directions.</p></div><div class="stc-map-controls"><button type="button" class="btn btn-primary stc-map-choice active" data-map-office="head">Head Office</button><button type="button" class="btn btn-outline-light stc-map-choice" data-map-office="branch">Ugep Branch</button></div></div><div class="stc-map-frame-wrap"><iframe id="stcOfficeMap" title="Stanley Tech Connect head office map" src="https://maps.google.com/maps?q=No.%2017%20Hon.%20Dr.%20Alex%20Egbona%20Road%2C%20Agbara%20Ekureku%2C%20Abi%20LGA%2C%20Cross%20River%20State%2C%20Nigeria&z=15&output=embed" width="100%" height="420" loading="lazy" referrerpolicy="no-referrer-when-downgrade" allowfullscreen></iframe></div><div class="stc-map-footer"><strong id="stcMapAddress">No. 17 Hon. Dr. Alex Egbona Road, Agbara Ekureku, Abi LGA, Cross River State, Nigeria</strong><a id="stcMapDirections" class="btn btn-primary" href="https://www.google.com/maps/search/?api=1&amp;query=No.%2017%20Hon.%20Dr.%20Alex%20Egbona%20Road%2C%20Agbara%20Ekureku%2C%20Abi%20LGA%2C%20Cross%20River%20State%2C%20Nigeria" target="_blank" rel="noopener noreferrer">Get directions ↗</a></div></section>'
 };
 pages.graduates=()=>{
  const photos=window.stcGraduateGallery||[];
  const cards=photos.map(p=>'<figure class="graduate-photo-card"><img src="'+esc(p.url)+'" alt="'+esc(p.title)+'" loading="lazy"><figcaption><b>'+esc(p.title)+'</b><span>'+esc(p.description||"Stanley Tech Connect graduate")+'</span></figcaption></figure>').join("");
  return head("STC COMMUNITY","Celebrating our graduates","A gallery of learners, achievements, graduation days and milestones from the Stanley Tech Connect community.")+block('<div class="graduate-gallery-grid">'+(cards||'<div class="empty-state">Graduation photos will appear here as STC publishes them.</div>')+'</div>')+action("Your journey starts here","Learn practical skills, build real projects and celebrate your own milestone with STC.","Explore our training programmes");
 };
 if(!pages[page]){location.hash="#page/services";return;}
 $("#publicSite").classList.add("hidden");$("#pageView").classList.remove("hidden");
 const pageLinks=[["Home","#home"],["About","#page/about"],["Services","#page/services"],["Portfolio","#page/portfolio"],["Training","#page/training"],["Graduates","#page/graduates"],["Contact","#page/contact"]];
 const pageNavigation='<nav class="stc-route-nav" aria-label="Main site navigation"><a class="stc-route-brand" href="#home">STANLEY TECH CONNECT</a><div class="stc-route-links">'+pageLinks.map(([label,href])=>'<a href="'+href+'"'+(href==="#page/"+page?' class="active" aria-current="page"':'')+'>'+label+'</a>').join("")+'</div></nav>';
 $("#pageView").innerHTML=pageNavigation+pages[page]();$("#siteFooter").classList.remove("hidden");
 if(page==="contact"){
  const offices={
   head:{label:"Head Office",address:"No. 17 Hon. Dr. Alex Egbona Road, Agbara Ekureku, Abi LGA, Cross River State, Nigeria"},
   branch:{label:"Ugep Branch",address:"John Ifere Street, Ntankpo Close, Federal Polytechnic Ugep, Cross River State, Nigeria"}
  };
  const map=$("#stcOfficeMap"),address=$("#stcMapAddress"),directions=$("#stcMapDirections");
  $$("#pageView [data-map-office]").forEach(button=>button.addEventListener("click",()=>{
   const office=offices[button.dataset.mapOffice];if(!office||!map)return;
   const query=encodeURIComponent(office.address);
   map.src="https://maps.google.com/maps?q="+query+"&z=15&output=embed";
   map.title="Stanley Tech Connect "+office.label+" map";
   address.textContent=office.address;
   directions.href="https://www.google.com/maps/search/?api=1&query="+query;
   $$("#pageView [data-map-office]").forEach(item=>item.classList.toggle("active",item===button));
  }));
 }
 if(page==="about"){
  const team=window.stcAboutTeam||[];
  const modal=$("#aboutTeamModal"), content=$("#aboutTeamModalContent");
  const close=()=>{modal?.classList.add("hidden");document.body.classList.remove("about-modal-open");};
  $$("#pageView [data-about-member]").forEach(card=>card.addEventListener("click",()=>{
   const m=team[Number(card.dataset.aboutMember)];if(!m||!modal||!content)return;
   const gallery=(m.gallery||[]).map((img,i)=>'<figure><img src="/assets/'+img+'" alt="'+esc(m.name)+' — photo '+(i+1)+'" loading="lazy"></figure>').join("");
   content.innerHTML='<div class="lovable-about-modal-hero"><img src="/assets/'+m.img+'" alt="'+esc(m.name)+'"></div><div class="lovable-about-modal-body"><span class="lovable-about-pill">'+esc(m.role)+'</span><h2>'+esc(m.name)+'</h2><p>'+esc(m.bio)+'</p><h3>Skills &amp; Expertise</h3><div class="lovable-about-skill-list">'+m.skills.map(x=>'<span>✓ '+esc(x)+'</span>').join("")+'</div>'+(gallery?'<h3 class="lovable-about-gallery-title">Training Photos &amp; Work</h3><div class="lovable-about-modal-gallery">'+gallery+'</div>':'')+'<div class="lovable-about-actions"><a class="btn btn-primary" href="#page/contact">Contact</a><a class="btn btn-outline-light" href="https://wa.me/2347041145338?text='+encodeURIComponent("Hello "+m.name+", I saw your profile on Stanley Tech Connect and would like to chat.")+'" target="_blank" rel="noreferrer">WhatsApp</a></div></div>';
   modal.classList.remove("hidden");document.body.classList.add("about-modal-open");
  }));
  $("#aboutTeamClose")?.addEventListener("click",close);
  modal?.addEventListener("click",e=>{if(e.target===modal)close();});
  document.addEventListener("keydown",e=>{if(e.key==="Escape"&&!modal.classList.contains("hidden"))close();},{once:false});
 }
 window.scrollTo({top:0,behavior:"instant"});
 $$("#pageView [data-filter]").forEach(b=>b.addEventListener("click",()=>{$$("#pageView [data-filter]").forEach(x=>x.classList.toggle("active",x===b));$$("#pageView [data-category]").forEach(x=>x.classList.toggle("hidden",b.dataset.filter!=="All"&&x.dataset.category!==b.dataset.filter));}));
 if(location.hash==="#page/services"){
  const search=$("#serviceSearch"), cards=$$(".stc-service-card"), empty=$("#servicesEmpty");
  const applyServiceSearch=()=>{
   const term=(search?.value||"").trim().toLowerCase();
   const category=$$("#pageView [data-filter].active")[0]?.dataset.filter||"All";
   let visible=0;
   cards.forEach(card=>{
    const categoryMatch=category==="All"||card.dataset.category===category;
    const textMatch=!term||(card.dataset.serviceSearch||"").includes(term);
    const show=categoryMatch&&textMatch;
    card.classList.toggle("hidden",!show);
    if(show)visible++;
   });
   empty?.classList.toggle("hidden",visible>0);
  };
  search?.addEventListener("input",applyServiceSearch);
  $$("#pageView [data-filter]").forEach(button=>button.addEventListener("click",applyServiceSearch));
 }
 if(page==="portfolio"){
  const search=$("#portfolioSearch"),tiles=$$("#pageView .portfolio-tile");
  search?.addEventListener("input",()=>{const term=search.value.toLowerCase();tiles.forEach(tile=>tile.classList.toggle("hidden",!((tile.dataset.title+" "+tile.dataset.description+" "+tile.dataset.category).toLowerCase().includes(term))));});
 }
 $$("#pageView [data-title]").forEach(t=>t.addEventListener("click",()=>{const modal=$("#portfolioModal");if(!modal)return;$("#modalCategory").textContent=t.dataset.category;$("#modalTitle").textContent=t.dataset.title;$("#modalDescription").textContent=t.dataset.description;modal.classList.remove("hidden");}));
 $("#closePortfolioModal")?.addEventListener("click",()=>$("#portfolioModal")?.classList.add("hidden"));
 $("#portfolioModal")?.addEventListener("click",e=>{if(e.target.id==="portfolioModal")e.currentTarget.classList.add("hidden");});
 const bindForm=(form,training)=>{if(!form)return;form.addEventListener("submit",async e=>{
  e.preventDefault();const d=Object.fromEntries(new FormData(form).entries());const message=training?
   "Course: "+d.course+"\nPreferred start: "+(d.startDate||"Not specified")+"\nMode: "+(d.mode||"Not specified")+"\nInstitution: "+(d.institution||"Not specified")+"\nCourse of study: "+(d.study||"Not specified")+"\nLevel: "+(d.level||"Not specified")+"\nPlacement duration: "+(d.duration||"Not specified")+"\nAdditional details: "+(d.message||"None"):d.message;
  const status=training?$("#trainingStatus"):$("#contactRouteStatus");const button=$("button[type=submit]",form);if(button)button.disabled=true;if(status)status.textContent="Submitting securely to Stanley Tech Connect…";
  try{const result=await api("/api/enquiries",{method:"POST",body:JSON.stringify({name:d.name,email:d.email,phone:d.phone||"",service:training?"Training Application":"General Enquiry",subject:training?"Training Application — "+d.course:d.subject,message})});if(status)status.textContent=result.message+" Reference: "+result.reference+". STC will contact you using the email address provided.";form.reset();}
  catch(err){if(status)status.textContent=err.message;toast(err.message,true);}finally{if(button)button.disabled=false;}
 });}; bindForm($("#trainingApplyForm"),true);
}
window.addEventListener("hashchange",renderPageRoute);
window.addEventListener("DOMContentLoaded",renderPageRoute);



async function renderCertificateVerification(){
 const number=new URLSearchParams(window.location.search).get("verify");
 if(!number)return;
 const shell=document.createElement("section");shell.id="stcCertificateVerification";
 shell.style.cssText="position:fixed;inset:0;z-index:99999;overflow:auto;background:#f1f5f9;padding:32px 16px;font-family:Inter,Arial,sans-serif;color:#172033";
 shell.innerHTML='<div style="max-width:720px;margin:5vh auto;background:#fff;border:1px solid #dbe3ed;border-radius:20px;padding:30px;box-shadow:0 20px 60px #0f172a18"><div style="display:flex;align-items:center;gap:14px;margin-bottom:22px"><img src="/assets/logo.png" alt="STC logo" style="width:58px;height:58px;object-fit:contain"><div><strong style="display:block;letter-spacing:1px;color:#12345b">STANLEY TECH CONNECT</strong><span style="color:#64748b;font-size:13px">Official certificate verification</span></div></div><div id="stcVerifyResult" style="padding:16px;border-radius:12px;background:#f1f5f9">Checking certificate authenticity…</div><div id="stcVerifyDetails" style="margin-top:20px"></div><p style="font-size:12px;color:#64748b;margin-top:24px">This verification record is provided by Stanley Tech Connect. If you believe a certificate is being misrepresented, contact STC through its official website.</p><a href="/" style="display:inline-block;margin-top:8px;color:#1554a0;font-weight:700">Visit Stanley Tech Connect</a></div>';
 document.body.appendChild(shell);
 const result=shell.querySelector("#stcVerifyResult"),details=shell.querySelector("#stcVerifyDetails");
 try{
  const response=await fetch("/api/public/certificates/"+encodeURIComponent(number));
  const data=await response.json();
  if(!response.ok||!data.verified||!data.certificate)throw new Error(data.error||"This certificate could not be authenticated.");
  const c=data.certificate,external=c.certificate_type==="external",client=c.certificate_type==="service";
  result.style.cssText="padding:16px;border-radius:12px;background:#ecfdf5;color:#065f46";
  result.innerHTML='<strong style="font-size:20px">✓ VALID STANLEY TECH CONNECT CERTIFICATE</strong><p style="margin:7px 0 0">'+(external?"This confirms Stanley Tech Connect designed and issued this certificate to the named recipient.":client?"This confirms Stanley Tech Connect issued this certificate for the stated client project or service.":"This confirms the named recipient successfully completed the stated STC training programme.")+'</p>';
  const rows=[["Recipient",c.recipient_name],["Certificate title",c.certificate_title],["Course / programme",c.programme],["Certificate number",c.certificate_number],["Programme period",c.period_start_date||c.period_end_date?((c.period_start_date?new Date(c.period_start_date+"T00:00:00").toLocaleDateString("en",{month:"long",year:"numeric"}):"")+(c.period_end_date?" – "+new Date(c.period_end_date+"T00:00:00").toLocaleDateString("en",{month:"long",year:"numeric"}):"")):"Not recorded"],["Date issued",c.issued_at?new Date(c.issued_at).toLocaleDateString("en",{day:"numeric",month:"long",year:"numeric"}):"Not recorded"],["Issued by",c.signer_name],["Official title",c.signer_title]];
  details.innerHTML='<dl style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;margin:0">'+rows.map(([k,v])=>'<div style="padding:13px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px"><dt style="font-size:12px;color:#64748b;margin-bottom:5px">'+esc(k)+'</dt><dd style="margin:0;font-weight:700;overflow-wrap:anywhere">'+esc(v||"—")+'</dd></div>').join("")+'</dl>';
 }catch(error){
  result.style.cssText="padding:16px;border-radius:12px;background:#fff1f2;color:#9f1239";
  result.innerHTML='<strong style="font-size:20px">✕ CERTIFICATE NOT VERIFIED</strong><p style="margin:7px 0 0">'+esc(error.message)+'</p><p style="margin:7px 0 0">Check the certificate number or contact Stanley Tech Connect.</p>';
 }
}

async function renderAwardVerification(){
 const number=new URLSearchParams(window.location.search).get("award");if(!number)return;
 const shell=document.createElement("section");shell.id="stcAwardVerification";shell.style.cssText="position:fixed;inset:0;z-index:100000;overflow:auto;background:#f1f5f9;padding:32px 16px;font-family:Inter,Arial,sans-serif;color:#172033";
 shell.innerHTML='<div style="max-width:720px;margin:5vh auto;background:#fff;border:1px solid #dbe3ed;border-radius:20px;padding:30px;box-shadow:0 20px 60px #0f172a18"><div style="display:flex;align-items:center;gap:14px;margin-bottom:22px"><img src="/assets/logo.png" alt="STC logo" style="width:58px;height:58px;object-fit:contain"><div><strong style="display:block;letter-spacing:1px;color:#12345b">STANLEY TECH CONNECT</strong><span style="color:#64748b;font-size:13px">Official award verification</span></div></div><div id="stcAwardVerifyResult" style="padding:16px;border-radius:12px;background:#f1f5f9">Checking award authenticity…</div><div id="stcAwardVerifyDetails" style="margin-top:20px"></div><a href="/" style="display:inline-block;margin-top:24px;color:#1554a0;font-weight:700">Visit Stanley Tech Connect</a></div>';
 document.body.appendChild(shell);const result=shell.querySelector("#stcAwardVerifyResult"),details=shell.querySelector("#stcAwardVerifyDetails");
 try{const response=await fetch("/api/public/awards/"+encodeURIComponent(number));const data=await response.json();if(!response.ok||!data.verified||!data.award)throw new Error(data.error||"This award could not be authenticated.");const a=data.award;result.style.cssText="padding:16px;border-radius:12px;background:#ecfdf5;color:#065f46";result.innerHTML='<strong style="font-size:20px">✓ VALID STANLEY TECH CONNECT AWARD</strong><p style="margin:7px 0 0">This confirms Stanley Tech Connect officially issued this award to the named recipient.</p>';const rows=[["Recipient",a.recipient_name],["Award title",a.award_title],["Category",a.award_type],["Recognition level",a.award_level],["Scope",a.award_scope],["Recipient role",a.recipient_role],["Recognition period",a.award_period],["Achievement date",a.achievement_date],["Award year",a.award_year],["Award number",a.award_number],["Date issued",a.issued_at?new Date(a.issued_at).toLocaleDateString("en",{day:"numeric",month:"long",year:"numeric"}):"Not recorded"],["Issued by",a.signer_name],["Official title",a.signer_title]];details.innerHTML='<dl style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;margin:0">'+rows.map(([k,v])=>'<div style="padding:13px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px"><dt style="font-size:12px;color:#64748b;margin-bottom:5px">'+esc(k)+'</dt><dd style="margin:0;font-weight:700;overflow-wrap:anywhere">'+esc(v||"—")+'</dd></div>').join("")+'</dl>';}catch(error){result.style.cssText="padding:16px;border-radius:12px;background:#fff1f2;color:#9f1239";result.innerHTML='<strong style="font-size:20px">✕ AWARD NOT VERIFIED</strong><p style="margin:7px 0 0">'+esc(error.message)+'</p><p style="margin:7px 0 0">Check the award number or contact Stanley Tech Connect.</p>';}
}
window.addEventListener("DOMContentLoaded",renderCertificateVerification);
window.addEventListener("DOMContentLoaded",renderAwardVerification);
