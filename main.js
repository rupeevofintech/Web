/* ============ SETTINGS: change these two lines ============ */
// Your WhatsApp number with country code, digits only (example: 919876543210)
var WHATSAPP_NUMBER = "918766386613";
// Optional: a Formspree (or similar) form URL. If you fill this, leads are sent there instead of WhatsApp.
var FORM_ENDPOINT = "";
/* ========================================================= */

(function () {
  "use strict";

  var $ = function (id) { return document.getElementById(id); };

  var LOAN_NAMES = {
    "used-car": "Used car loan",
    "car-against": "Loan against car",
    "top-up": "Top-up loan",
    "personal": "Personal loan"
  };

  // Starting examples for each loan type (amount in rupees, tenure in months, rate in % per year)
  var PRESETS = {
    "used-car":    { amount: 600000, tenure: 60, rate: 11 },
    "car-against": { amount: 300000, tenure: 48, rate: 13 },
    "top-up":      { amount: 200000, tenure: 48, rate: 12.5 },
    "personal":    { amount: 300000, tenure: 36, rate: 14 }
  };

  function inr(n) { return "₹" + Math.round(n).toLocaleString("en-IN"); }

  function words(n) {
    if (n >= 10000000) return "₹" + (n / 10000000).toFixed(2).replace(/\.?0+$/, "") + " Cr";
    if (n >= 100000) return "₹" + (n / 100000).toFixed(2).replace(/\.?0+$/, "") + " lakh";
    return inr(n);
  }

  function durationText(m) {
    var y = Math.floor(m / 12), r = m % 12, s = "";
    if (y) s += y + (y === 1 ? " year" : " years");
    if (r) s += (s ? " " : "") + r + " months";
    return s;
  }

  function setFill(input) {
    var pct = ((input.value - input.min) / (input.max - input.min)) * 100;
    input.style.setProperty("--fill", pct + "%");
  }

  /* ---------- Mobile menu ---------- */
  var menuBtn = $("menuBtn"), nav = $("mainNav");
  if (menuBtn && nav) {
    menuBtn.addEventListener("click", function () {
      var open = nav.classList.toggle("open");
      menuBtn.setAttribute("aria-expanded", open ? "true" : "false");
    });
  }

  /* ---------- Calculator (only on pages that have it) ---------- */
  var amount = $("amount"), tenure = $("tenure"), rate = $("rate");
  var currentType = "used-car";

  function calc() {
    var P = Number(amount.value), n = Number(tenure.value), annual = Number(rate.value);
    var r = annual / 12 / 100;
    var emi = r === 0 ? P / n : (P * r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1);
    var total = emi * n, interest = total - P;

    $("amountOut").textContent = words(P);
    $("tenureOut").textContent = durationText(n);
    $("rateOut").textContent = annual.toFixed(2).replace(/\.?0+$/, "") + "%";
    $("emi").textContent = inr(emi);
    $("principal").textContent = inr(P);
    $("interest").textContent = inr(interest);
    $("total").textContent = inr(total);

    var pPct = (P / total) * 100;
    $("splitP").style.width = pPct + "%";
    $("splitI").style.width = (100 - pPct) + "%";
    [amount, tenure, rate].forEach(setFill);
  }

  function selectType(type, applyPreset) {
    currentType = type;
    var tabs = document.querySelectorAll(".tabs button");
    for (var i = 0; i < tabs.length; i++) {
      tabs[i].setAttribute("aria-selected", tabs[i].getAttribute("data-type") === type ? "true" : "false");
    }
    if (applyPreset) {
      var p = PRESETS[type];
      amount.value = p.amount; tenure.value = p.tenure; rate.value = p.rate;
    }
    calc();
  }

  if (amount && tenure && rate) {
    document.querySelectorAll(".tabs button").forEach(function (btn) {
      btn.addEventListener("click", function () { selectType(btn.getAttribute("data-type"), true); });
    });
    [amount, tenure, rate].forEach(function (el) { el.addEventListener("input", calc); });

    // Loan pages can set a starting loan type: <body data-loan="personal">
    var start = document.body.getAttribute("data-loan");
    selectType(PRESETS[start] ? start : "used-car", true);

    var applyBtn = $("applyFromCalc");
    if (applyBtn) {
      // Send calculator values to the apply form on the next page via the address
      applyBtn.addEventListener("click", function (e) {
        if ($("leadForm")) {
          $("loanType").value = currentType;
          $("formAmount").value = Number(amount.value).toLocaleString("en-IN");
        } else {
          e.preventDefault();
          window.location.href = "/contact?loan=" + currentType + "&amount=" + amount.value + "#apply";
        }
      });
    }
  }

  /* ---------- Lead form (only on pages that have it) ---------- */
  var form = $("leadForm"), statusEl = $("formStatus");

  if (form) {
    var params = new URLSearchParams(window.location.search);
    var qLoan = params.get("loan"), qAmount = params.get("amount");
    if (qLoan && LOAN_NAMES[qLoan]) $("loanType").value = qLoan;
    else if (document.body.getAttribute("data-loan") && LOAN_NAMES[document.body.getAttribute("data-loan")]) $("loanType").value = document.body.getAttribute("data-loan");
    if (qAmount && /^\d+$/.test(qAmount)) $("formAmount").value = Number(qAmount).toLocaleString("en-IN");
    else if (amount) $("formAmount").value = Number(amount.value).toLocaleString("en-IN");

    document.querySelectorAll("[data-pick]").forEach(function (a) {
      a.addEventListener("click", function () {
        var type = a.getAttribute("data-pick");
        $("loanType").value = type;
        if (amount) { selectType(type, true); $("formAmount").value = Number(amount.value).toLocaleString("en-IN"); }
      });
    });

    var showError = function (field, message) {
      var el = form.querySelector('.err[data-for="' + field + '"]');
      var input = form.elements[field];
      if (el) el.textContent = message || "";
      if (input && input.classList) input.classList.toggle("invalid", !!message);
    };

    var validate = function () {
      var ok = true;
      var name = form.elements.name.value.trim();
      var mobile = form.elements.mobile.value.trim();
      var city = form.elements.city.value.trim();
      var amt = Number(form.elements.amount.value.replace(/[^\d]/g, ""));
      ["name", "mobile", "city", "amount", "consent"].forEach(function (f) { showError(f, ""); });

      if (name.length < 2) { showError("name", "Enter your full name."); ok = false; }
      if (!/^[6-9]\d{9}$/.test(mobile)) { showError("mobile", "Enter a 10-digit Indian mobile number starting with 6, 7, 8 or 9."); ok = false; }
      if (city.length < 2) { showError("city", "Enter your city."); ok = false; }
      if (!amt || amt < 10000) { showError("amount", "Enter the amount you need, for example 500000."); ok = false; }
      if (!form.elements.consent.checked) { showError("consent", "Tick this box so we can contact you."); ok = false; }
      return ok;
    };

    form.elements.mobile.addEventListener("input", function (e) {
      e.target.value = e.target.value.replace(/\D/g, "").slice(0, 10);
    });

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      statusEl.textContent = "";
      statusEl.className = "status";
      if (!validate()) return;

      var data = {
        name: form.elements.name.value.trim(),
        mobile: form.elements.mobile.value.trim(),
        city: form.elements.city.value.trim(),
        loanType: LOAN_NAMES[form.elements.loanType.value],
        amount: form.elements.amount.value.replace(/[^\d]/g, "")
      };

      if (FORM_ENDPOINT) {
        statusEl.textContent = "Sending your request…";
        fetch(FORM_ENDPOINT, {
          method: "POST",
          headers: { "Content-Type": "application/json", "Accept": "application/json" },
          body: JSON.stringify(data)
        }).then(function (res) {
          if (!res.ok) throw new Error("bad response");
          form.reset();
          statusEl.className = "status ok";
          statusEl.textContent = "Request sent. We will call you on the number you gave.";
        }).catch(function () {
          statusEl.className = "status bad";
          statusEl.textContent = "The request could not be sent. Check your internet and try again.";
        });
        return;
      }

      var msg = "Loan request\n" +
        "Name: " + data.name + "\n" +
        "Mobile: " + data.mobile + "\n" +
        "City: " + data.city + "\n" +
        "Loan: " + data.loanType + "\n" +
        "Amount: ₹" + Number(data.amount).toLocaleString("en-IN");
      window.open("https://wa.me/" + WHATSAPP_NUMBER + "?text=" + encodeURIComponent(msg), "_blank", "noopener");
      statusEl.className = "status ok";
      statusEl.textContent = "WhatsApp is opening with your details. Press send there to finish.";
    });
  }
})();
