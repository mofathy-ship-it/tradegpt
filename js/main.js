(function () {
  "use strict";

  var cfg = window.TRADEGPT_CONFIG || {};
  var form = document.getElementById("lead-form");
  var btn = document.getElementById("submit");
  var btnLabel = btn.querySelector(".btn-label");
  var btnHtml = btnLabel.innerHTML;
  var statusBox = document.getElementById("status");
  var openedAt = Date.now();
  var submissionId = newId();   // يبقى ثابتاً عند إعادة المحاولة حتى لا يتكرر الصف
  var sending = false;

  // يجب أن تطابق القواعد نفسها في google-apps-script/Code.gs
  var PHONE_RULES = {
    "+971": { re: /^5\d{8}$/, example: "50 123 4567", hint: "رقم الجوال الإماراتي 9 أرقام ويبدأ بـ 5." },
    "+965": { re: /^[4569]\d{7}$/, example: "5012 3456", hint: "رقم الجوال الكويتي 8 أرقام ويبدأ بـ 4 أو 5 أو 6 أو 9." },
    "+974": { re: /^[3567]\d{7}$/, example: "3312 3456", hint: "رقم الجوال القطري 8 أرقام ويبدأ بـ 3 أو 5 أو 6 أو 7." }
  };
  var NAME_RE = /^[\p{L}\p{M}][\p{L}\p{M}\s'’.\-]{0,49}$/u;
  var EMAIL_RE = /^[a-z0-9][a-z0-9._%+\-]*@[a-z0-9](?:[a-z0-9\-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9\-]*[a-z0-9])?)*\.[a-z]{2,}$/i;

  var RADIOS = ["aiInterest", "investmentRange"];

  function newId() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    var b = crypto.getRandomValues(new Uint8Array(16));
    return Array.from(b, function (x) { return x.toString(16).padStart(2, "0"); }).join("")
      .replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
  }

  // يحول الأرقام العربية والفارسية إلى لاتينية
  function latinDigits(s) {
    return s.replace(/[٠-٩]/g, function (d) { return d.charCodeAt(0) - 0x660; })
            .replace(/[۰-۹]/g, function (d) { return d.charCodeAt(0) - 0x6f0; });
  }

  // يقبل 0501234567 و +971501234567 و 00971501234567 ويعيد الرقم المحلي فقط
  function localPhone(raw, code) {
    var s = latinDigits(raw).replace(/[^\d+]/g, "");
    var cc = code.slice(1);
    if (s.indexOf("+") === 0) s = s.slice(1).indexOf(cc) === 0 ? s.slice(1 + cc.length) : s;
    else if (s.indexOf("00" + cc) === 0) s = s.slice(2 + cc.length);
    else if (s.indexOf(cc) === 0 && PHONE_RULES[code].re.test(s.slice(cc.length))) s = s.slice(cc.length);
    if (code === "+971") s = s.replace(/^0/, "");
    return s;
  }

  function clean(s) { return s.replace(/\s+/g, " ").trim(); }

  function read() {
    var f = form.elements;
    var code = f.countryCode.value;
    return {
      firstName: clean(f.firstName.value),
      lastName: clean(f.lastName.value),
      countryCode: code,
      phone: localPhone(f.phone.value, code),
      email: f.email.value.trim().toLowerCase(),
      aiInterest: f.aiInterest.value,
      investmentRange: f.investmentRange.value,
      consent: f.consent.checked
    };
  }

  var checks = {
    firstName: function (d) { return !d.firstName ? "اكتب اسمك الأول." : NAME_RE.test(d.firstName) ? "" : "اكتب الاسم بالحروف فقط."; },
    lastName: function (d) { return !d.lastName ? "اكتب اسم العائلة." : NAME_RE.test(d.lastName) ? "" : "اكتب الاسم بالحروف فقط."; },
    phone: function (d) { var r = PHONE_RULES[d.countryCode]; return !d.phone ? "اكتب رقم هاتفك." : r.re.test(d.phone) ? "" : r.hint; },
    email: function (d) { return !d.email ? "اكتب بريدك الإلكتروني." : EMAIL_RE.test(d.email) && d.email.indexOf("..") < 0 ? "" : "تأكد من البريد، مثال: name@example.com"; },
    aiInterest: function (d) { return d.aiInterest ? "" : "اختر إجابة."; },
    investmentRange: function (d) { return d.investmentRange ? "" : "اختر المبلغ المتوقع."; },
    consent: function (d) { return d.consent ? "" : "نحتاج موافقتك حتى نقدر نتواصل معك."; }
  };

  function control(name) { return RADIOS.indexOf(name) >= 0 ? form.querySelector("[name=" + name + "]") : form.elements[name]; }

  function showError(name, msg) {
    var err = document.getElementById(name + "-err");
    err.textContent = msg;
    err.closest(".field").classList.toggle("invalid", !!msg);
    var els = RADIOS.indexOf(name) >= 0 ? form.querySelectorAll("[name=" + name + "]") : [form.elements[name]];
    els.forEach(function (el) { if (msg) el.setAttribute("aria-invalid", "true"); else el.removeAttribute("aria-invalid"); });
  }

  function validate(data) {
    var first = null;
    Object.keys(checks).forEach(function (n) {
      var msg = checks[n](data);
      showError(n, msg);
      if (msg && !first) first = n;
    });
    if (first) control(first).focus();
    return !first;
  }

  function isInvalid(name) { return document.getElementById(name + "-err").closest(".field").classList.contains("invalid"); }

  form.addEventListener("focusout", function (e) {
    var n = e.target.name;
    if ((n === "firstName" || n === "lastName" || n === "phone" || n === "email") && e.target.value) showError(n, checks[n](read()));
  });
  form.addEventListener("input", function (e) {
    var n = e.target.name === "countryCode" ? "phone" : e.target.name;
    if (checks[n] && isInvalid(n)) showError(n, checks[n](read()));
  });
  form.elements.countryCode.addEventListener("change", function () {
    form.elements.phone.placeholder = PHONE_RULES[this.value].example;
  });

  function setStatus(msg) {
    statusBox.hidden = !msg;
    statusBox.textContent = msg || "";
  }

  function setSending(on) {
    sending = on;
    btn.disabled = on;
    if (on) btnLabel.textContent = "جاري إرسال بياناتك…"; else btnLabel.innerHTML = btnHtml;
  }

  function leadSource() {
    var q = new URLSearchParams(location.search);
    var parts = [cfg.LEAD_SOURCE || "TradeGPT Landing Page"];
    ["utm_source", "utm_medium", "utm_campaign"].forEach(function (k) {
      if (q.get(k)) parts.push(k + "=" + q.get(k).slice(0, 60));
    });
    return parts.join(" | ");
  }

  function finish(title, text) {
    form.hidden = true;
    document.getElementById("done-title").textContent = title;
    document.getElementById("done-text").textContent = text;
    var done = document.getElementById("done");
    done.hidden = false;
    done.focus({ preventScroll: true });
    done.scrollIntoView({ block: "center" });
  }

  var FAIL = "ما وصلت بياناتك. تأكد من اتصالك بالإنترنت وحاول مرة ثانية، وبياناتك باقية في النموذج.";
  var MESSAGES = {
    RATE_LIMIT: "عندنا ضغط تسجيل حالياً. انتظر دقيقة وحاول مرة ثانية.",
    REJECTED: "ما قدرنا نقبل الطلب. انتظر ثواني ثم اضغط زر التسجيل مرة ثانية.",
    SERVER_ERROR: "صار خلل عندنا وما انحفظت بياناتك. حاول مرة ثانية بعد شوي."
  };

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    if (sending) return;
    setStatus("");
    var data = read();
    if (!validate(data)) return;

    if (!/^https?:\/\/.+/.test(cfg.ENDPOINT || "")) {
      setStatus("التسجيل غير مفعّل حالياً، وما انحفظت بياناتك.");
      console.warn("TradeGPT: ضع رابط Apps Script في js/config.js (ENDPOINT).");
      return;
    }

    data.website = form.elements.contact_note.value;
    data.elapsedMs = Date.now() - openedAt;
    data.submissionId = submissionId;
    data.leadSource = leadSource();
    data.pageUrl = location.href.slice(0, 500);

    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, 30000);
    setSending(true);

    // text/plain يتجنب طلب CORS المسبق الذي لا يدعمه Apps Script
    fetch(cfg.ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(data),
      redirect: "follow",
      signal: ctrl.signal
    })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (res) {
        if (res.ok) return finish("تم تسجيلك", "وصلتنا بياناتك، وفريق TradeGPT بيتواصل معك قريباً.");
        if (res.code === "DUPLICATE") return finish("أنت مسجل معنا من قبل", "بياناتك محفوظة عندنا، وما تحتاج تسجل مرة ثانية.");
        if (res.code === "VALIDATION" && checks[res.field]) {
          showError(res.field, checks[res.field](data) || "تأكد من هذا الحقل.");
          control(res.field).focus();
          return;
        }
        setStatus(MESSAGES[res.code] || MESSAGES.SERVER_ERROR);
      })
      .catch(function (err) { console.error("TradeGPT:", err); setStatus(FAIL); })
      .finally(function () { clearTimeout(timer); setSending(false); });
  });

  document.getElementById("year").textContent = new Date().getFullYear();
  if (cfg.CONTACT_EMAIL) {
    var a = document.getElementById("contact-link");
    a.href = "mailto:" + cfg.CONTACT_EMAIL;
    a.textContent = cfg.CONTACT_EMAIL;
    document.getElementById("privacy-contact").hidden = false;
  }
})();
