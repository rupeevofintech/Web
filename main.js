/* ============ SETTINGS: change these lines ============ */
// Your WhatsApp number with country code, digits only. Example: "919876543210"
var WHATSAPP_NUMBER = "918766386613";
// Leave this empty. Leads go to your WhatsApp number above.
var FORM_ENDPOINT = "";
// Link of your partner's credit score page (where the customer enters the OTP). Example: "https://partner-site.com/credit-score"
var CREDIT_SCORE_URL = "https://www.cibil.com/freecibilscore";
/* ========================================================= */

(function () {
  "use strict";

  document.documentElement.classList.add("js");
  var reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var $ = function (id) { return document.getElementById(id); };

  // Use the system font immediately, then apply the web fonts once their CSS is ready.
  var blogFonts = document.querySelector("link[data-blog-fonts]");
  if (blogFonts) {
    if (blogFonts.sheet) blogFonts.media = "all";
    else blogFonts.addEventListener("load", function () { blogFonts.media = "all"; }, { once: true });
  }

  var LOAN_NAMES = {
    "new-car": "New car loan",
    "used-car": "Used car loan",
    "car-against": "Loan against car",
    "top-up": "Car loan top-up",
    "balance-transfer": "Car loan balance transfer",
    "personal": "Personal loan",
    "business": "Business loan",
    "home": "Home loan"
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

  // Opens WhatsApp with the message, using the number from the settings at the top
  function openWhatsApp(msg, statusEl, fallbackIntro) {
    if (WHATSAPP_NUMBER.indexOf("X") !== -1) {
      statusEl.className = "status bad";
      statusEl.textContent = "The WhatsApp number is not set yet. Please contact us from the Contact page.";
      return;
    }
    var url = "https://wa.me/" + WHATSAPP_NUMBER + "?text=" + encodeURIComponent(msg);

    if (fallbackIntro) {
      statusEl.className = "status bad";
      statusEl.textContent = fallbackIntro;
      var a = document.createElement("a");
      a.className = "btn btn-black";
      a.style.margin = "10px 10px 0 0";
      a.href = url; a.target = "_blank"; a.rel = "noopener";
      a.textContent = "Send on WhatsApp";
      statusEl.appendChild(a);
      return;
    }

    window.open(url, "_blank", "noopener");
    statusEl.className = "status ok";
    statusEl.textContent = "WhatsApp is opening with your details. Press send there to finish.";
  }


  /* Car purchase and offer comparison */
  var quoteForm = $("quote-form");
  if (quoteForm) {
    var price = $("quote-price"), down = $("quote-down");
    var message = $("quote-message"), results = $("quote-results");

    function updatePurchase() {
      down.setCustomValidity("");
      if (price.validity.valid && down.valueAsNumber > price.valueAsNumber) {
        down.setCustomValidity("Down payment must be equal to or less than the car price.");
      }
      var valid = price.validity.valid && down.validity.valid;
      var principal = valid ? price.valueAsNumber - down.valueAsNumber : NaN;
      $("quote-principal").textContent = valid ? inr(principal) : "—";
      return principal;
    }

    function showOffer(key, principal) {
      var months = $("quote-months-" + key).valueAsNumber;
      var annualRate = $("quote-rate-" + key).valueAsNumber;
      var fee = $("quote-fee-" + key).valueAsNumber;
      var payment = monthlyPayment(principal, months, annualRate);
      var instalments = payment * months;
      var total = instalments + fee;
      $("quote-emi-" + key).textContent = inr(payment);
      $("quote-interest-" + key).textContent = inr(Math.max(0, instalments - principal));
      $("quote-total-" + key).textContent = inr(total);
      return Math.round(total);
    }

    function compareQuotes() {
      var principal = updatePurchase();
      results.hidden = true;
      message.textContent = "";
      if (!quoteForm.checkValidity()) return;
      if (principal === 0) {
        message.textContent = "Your down payment covers the full car price.";
        return;
      }
      var first = showOffer("a", principal);
      var second = showOffer("b", principal);
      message.textContent = first === second ? "Both offers have the same estimated total to the nearest rupee." :
        "Offer " + (first < second ? "A" : "B") + " costs about " + inr(Math.abs(first - second)) + " less over the full tenure.";
      results.hidden = false;
    }

    quoteForm.addEventListener("input", function () {
      var principal = updatePurchase();
      results.hidden = true;
      message.textContent = principal === 0 ? "Your down payment covers the full car price." : "";
    });
    quoteForm.addEventListener("submit", function (event) {
      event.preventDefault();
      compareQuotes();
    });
    compareQuotes();
  }

  document.querySelectorAll("[data-print]").forEach(function (button) {
    button.hidden = false;
    button.addEventListener("click", function () { window.print(); });
  });

  /* ---------- Shared site navigation ---------- */
  var menuBtn = $("menuBtn"), nav = $("mainNav");
  if (menuBtn && nav) {
    var header = nav.closest(".site-header");
    var sections = Array.from(nav.querySelectorAll("details"));
    var mobileLayout = window.matchMedia("(max-width: 960px)");
    header.classList.add("nav-ready");
    var hoverTimer;
    sections.forEach(function (section) {
      section.addEventListener("pointerenter", function (event) {
        if (event.pointerType !== "mouse" || mobileLayout.matches) return;
        clearTimeout(hoverTimer);
        hoverTimer = setTimeout(function () { section.open = true; }, 160);
      });
      section.addEventListener("pointerleave", function (event) {
        if (event.pointerType !== "mouse" || mobileLayout.matches) return;
        clearTimeout(hoverTimer);
        if (!section.contains(document.activeElement)) section.open = false;
      });
    });
    nav.addEventListener("pointerdown", function () { clearTimeout(hoverTimer); });

    function closeSections() {
      clearTimeout(hoverTimer);
      sections.forEach(function (section) { section.open = false; });
    }

    function setMenu(open) {
      nav.classList.toggle("open", open);
      menuBtn.setAttribute("aria-expanded", String(open));
      menuBtn.setAttribute("aria-label", open ? "Close menu" : "Open menu");
      if (!open) closeSections();
    }

    menuBtn.addEventListener("click", function () { setMenu(!nav.classList.contains("open")); });
    mobileLayout.addEventListener("change", function () { setMenu(false); });
    nav.addEventListener("click", function (event) {
      if (event.target.closest("a")) setMenu(false);
    });
    document.addEventListener("pointerdown", function (event) {
      if (!header.contains(event.target)) setMenu(false);
    });
    document.addEventListener("focusin", function (event) {
      if (!header.contains(event.target)) setMenu(false);
      else sections.forEach(function (section) {
        if (section.open && !section.contains(event.target)) section.open = false;
      });
    });
    document.addEventListener("keydown", function (event) {
      if (event.key !== "Escape") return;
      clearTimeout(hoverTimer);
      var current = nav.querySelector("details[open]");
      if (current) {
        current.open = false;
        current.querySelector("summary").focus();
      } else if (nav.classList.contains("open")) {
        setMenu(false);
        menuBtn.focus();
      }
    });
  }

  /* ---------- Calculator (only on pages that have it) ---------- */
  var amount = $("amount"), tenure = $("tenure"), rate = $("rate");
  var currentType = "used-car";
  var loanPicker = $("hero-product");

  function monthlyPayment(principal, months, annualRate) {
    var rate = annualRate / 1200;
    return rate === 0 ? principal / months : principal * rate / -Math.expm1(-months * Math.log1p(rate));
  }

  var salePrice = $("salePrice"), cashFees = $("cashFees");
  function estimateCash() {
    var price = salePrice.valueAsNumber;
    var fees = cashFees.valueAsNumber;
    var principal = Number(amount.value);
    var note = $("cashExplanation"), result = $("cashNeeded");
    if (!salePrice.checkValidity() || !cashFees.checkValidity()) {
      note.textContent = "Enter the price and fees in whole rupees. Enter 0 for no fees.";
      result.textContent = "";
      return;
    }
    if (principal > price) {
      note.textContent = "The loan exceeds the seller’s price. Reduce the amount or check the price.";
      result.textContent = "";
      return;
    }
    note.textContent = inr(price) + " price − " + inr(principal) + " loan + " + inr(fees) + " fees";
    result.textContent = inr(price - principal + fees) + " upfront";
  }

  function calc() {
    var P = Number(amount.value), n = Number(tenure.value), annual = Number(rate.value);
    var emi = monthlyPayment(P, n, annual);
    if (salePrice && currentType === "used-car") estimateCash();
    var enquiry = loanPicker ? $("applyFromCalc") : $("calculatorEnquiry");
    if (enquiry) enquiry.href = "/contact?loan=" + currentType + "&amount=" + P + "#apply";
    var total = emi * n, interest = total - P;

    $("amountOut").textContent = loanPicker ? inr(P) : words(P);
    $("tenureOut").textContent = loanPicker && n % 12 ? n + " months" : durationText(n);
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
    if (salePrice) {
      var onPurchase = type === "used-car";
      $("budgetTitle").textContent = onPurchase ? "How much cash will you need?" : "What will this loan cost?";
      $("purchaseEstimate").hidden = !onPurchase;
      $("otherProduct").hidden = onPurchase;
      $("calc-title").textContent = onPurchase ? "Used car loan EMI calculator" : LOAN_NAMES[type] + " EMI calculator";
    }
    var tabs = document.querySelectorAll(".tabs button");
    for (var i = 0; i < tabs.length; i++) {
      tabs[i].setAttribute("aria-pressed", tabs[i].getAttribute("data-type") === type ? "true" : "false");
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

    if (salePrice) {
      salePrice.addEventListener("input", estimateCash);
      cashFees.addEventListener("input", estimateCash);
    }
    // Loan pages can set a starting loan type: <body data-loan="personal">
    var start = document.body.getAttribute("data-loan");
    if (loanPicker) {
      document.querySelectorAll("[data-calc-type]").forEach(function (link) {
        link.addEventListener("click", function () {
          loanPicker.value = link.dataset.calcType;
          selectType(loanPicker.value, false);
        });
      });
      // Keep the user's budget when switching products on the home page.
      loanPicker.addEventListener("change", function () { selectType(loanPicker.value, false); });
      selectType(loanPicker.value, false);
    } else {
      selectType(PRESETS[start] ? start : "used-car", true);
    }

    var applyBtn = $("applyFromCalc");
    if (applyBtn && !loanPicker) {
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
    var chosenCity = params.get("city");
    if (chosenCity && /^[a-zA-Z][a-zA-Z .'-]{1,49}$/.test(chosenCity) && !form.elements.city.value) {
      form.elements.city.value = chosenCity.trim();
    }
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
      ["name", "mobile", "city", "loanType", "amount", "consent"].forEach(function (f) { showError(f, ""); });

      if (name.length < 2) { showError("name", "Enter your full name."); ok = false; }
      if (!/^[6-9]\d{9}$/.test(mobile)) { showError("mobile", "Enter a 10-digit Indian mobile number starting with 6, 7, 8 or 9."); ok = false; }
      if (city.length < 2) { showError("city", "Enter your city."); ok = false; }
      if (!form.elements.loanType.value) {
        showError("loanType", "Choose the loan you want to discuss.");
        ok = false;
      }
      if (!amt || amt < 10000) { showError("amount", "Enter the amount you need, for example 500000."); ok = false; }
      if (!form.elements.consent.checked) { showError("consent", "Please read and accept the enquiry consent to continue."); ok = false; }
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
          if (!res.ok) {
            return res.text().then(function (t) { throw new Error("HTTP " + res.status + " " + t); });
          }
          form.reset();
          statusEl.className = "status ok";
          statusEl.textContent = "Request sent. We will call you on the number you gave.";
        }).catch(function (err) {
          // The reason is shown in the browser console (F12) so you can fix the form link
          if (window.console) console.error("Lead form failed:", FORM_ENDPOINT, err && err.message);
          var fallbackMsg = "Loan request\nName: " + data.name + "\nMobile: " + data.mobile +
            "\nCity: " + data.city + "\nLoan: " + data.loanType +
            "\nAmount: ₹" + Number(data.amount).toLocaleString("en-IN");
          openWhatsApp(fallbackMsg, statusEl, "We could not send this online. Please tap below to send your request on WhatsApp: ");
        });
        return;
      }

      var msg = "Loan request\n" +
        "Name: " + data.name + "\n" +
        "Mobile: " + data.mobile + "\n" +
        "City: " + data.city + "\n" +
        "Loan: " + data.loanType + "\n" +
        "Amount: ₹" + Number(data.amount).toLocaleString("en-IN");
      openWhatsApp(msg, statusEl);
    });
    // Allow data entry only once the handler can prevent native submission.
    if ($("enquiryFields")) $("enquiryFields").disabled = false;
    if ($("enquiryFallback")) $("enquiryFallback").hidden = true;
  }

  // The locations page works as a list of direct links without JS.
  var citySearch = $("city-search");
  if (citySearch) {
    var locations = document.querySelectorAll("#city-list a");
    var cityLoan = $("city-loan");
    function updateCities() {
      var count = 0;
      var term = citySearch.value.trim().toLowerCase();
      locations.forEach(function (link) {
        var name = link.textContent.trim();
        link.hidden = !(name + " " + link.dataset.alias).toLowerCase().includes(term);
        if (!link.hidden) count++;
        var query = new URLSearchParams({ city: name });
        if (cityLoan.value) query.set("loan", cityLoan.value);
        link.href = "/contact?" + query.toString() + "#apply";
      });
      $("other-city").href = cityLoan.value ? "/contact?loan=" + cityLoan.value + "#apply" : "/contact#apply";
      $("city-status").textContent = count ? count + (count === 1 ? " city" : " cities") : "No match. Use the link below to enter your city.";
    }
    $("city-filters").hidden = false;
    citySearch.addEventListener("input", updateCities);
    cityLoan.addEventListener("change", updateCities);
    window.addEventListener("pageshow", updateCities);
    updateCities();
  }

  /* ---------- Hero slider ---------- */
  var slider = document.querySelector(".hero-slider");
  if (slider) {
    var slides = slider.querySelectorAll(".slide");
    var dotBtns = slider.querySelectorAll(".dot-btn");
    var idx = 0;

    var go = function (n) {
      idx = (n + slides.length) % slides.length;
      slides.forEach(function (sl, i) {
        var on = i === idx;
        sl.classList.toggle("active", on);
        sl.setAttribute("aria-hidden", on ? "false" : "true");
        sl.querySelectorAll("a").forEach(function (a) { a.tabIndex = on ? 0 : -1; });
      });
      dotBtns.forEach(function (d, i) {
        if (i === idx) d.setAttribute("aria-current", "true"); else d.removeAttribute("aria-current");
      });
    };
    $("prevSlide").addEventListener("click", function () { go(idx - 1); });
    $("nextSlide").addEventListener("click", function () { go(idx + 1); });
    dotBtns.forEach(function (d, i) { d.addEventListener("click", function () { go(i); }); });
    var x0 = null;
    slider.addEventListener("touchstart", function (e) { x0 = e.touches[0].clientX; }, { passive: true });
    slider.addEventListener("touchend", function (e) {
      if (x0 !== null) {
        var dx = e.changedTouches[0].clientX - x0;
        if (Math.abs(dx) > 50) go(idx + (dx < 0 ? 1 : -1));
      }
      x0 = null;
    }, { passive: true });

    go(0);
  }

  // Prefetch only nearby articles. Native navigation still handles links and Back.
  var articleLinks = document.querySelectorAll('.post-list a[href^="/blog/"], .editorial-articles a[href^="/blog/"], .mw-report-list a[href^="/blog/"]');
  var canPrefetch = HTMLScriptElement.supports && HTMLScriptElement.supports("speculationrules");
  var connection = navigator.connection;
  var limitData = connection && (connection.saveData || /2g/.test(connection.effectiveType));
  if (articleLinks.length && canPrefetch && !limitData && "IntersectionObserver" in window) {
    var prefetched = new Set();
    var articleObserver = new IntersectionObserver(function (entries) {
      var urls = [];
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        articleObserver.unobserve(entry.target);
        var url = entry.target.href;
        if (entry.target.origin !== location.origin || prefetched.has(url)) return;
        prefetched.add(url);
        urls.push(url);
      });
      if (!urls.length) return;
      var rules = document.createElement("script");
      rules.type = "speculationrules";
      rules.textContent = JSON.stringify({ prefetch: [{ urls: urls, eagerness: "immediate" }] });
      document.head.appendChild(rules);
    }, { rootMargin: "160px 0px" });
    articleLinks.forEach(function (link) { articleObserver.observe(link); });
  }

  /* ---------- Scroll reveal ---------- */
  var revealEls = document.querySelectorAll(".section .wrap > *, .cta-inner, .stats-grid > *");
  if ("IntersectionObserver" in window && !reduceMotion) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) { en.target.classList.add("in"); io.unobserve(en.target); }
      });
    }, { threshold: 0 });
    revealEls.forEach(function (el, i) {
      // Long articles and lists may never fit enough of their height into a phone viewport.
      if (el.matches("article.prose, .post-list, .editorial-articles") || el.closest(".used-plan") || el.getBoundingClientRect().top < window.innerHeight) return;
      el.classList.add("reveal");
      el.style.transitionDelay = (el.parentElement && el.parentElement.classList.contains("stats-grid")) ? (i % 4) * 90 + "ms" : "0ms";
      io.observe(el);
    });
  }

  /* ---------- Count-up numbers ---------- */
  var counters = document.querySelectorAll("[data-count]");
  var runCount = function (el) {
    var target = Number(el.getAttribute("data-count"));
    var suffix = el.getAttribute("data-suffix") || "";
    if (reduceMotion) { el.textContent = target.toLocaleString("en-IN") + suffix; return; }
    var t0 = null, dur = 1600;
    var step = function (ts) {
      if (t0 === null) t0 = ts;
      var p = Math.min((ts - t0) / dur, 1);
      var eased = 1 - Math.pow(1 - p, 3);
      el.textContent = Math.round(target * eased).toLocaleString("en-IN") + (p === 1 ? suffix : "");
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };
  if ("IntersectionObserver" in window) {
    var co = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) { if (en.isIntersecting) { runCount(en.target); co.unobserve(en.target); } });
    }, { threshold: 0.6 });
    counters.forEach(function (c) { co.observe(c); });
  }

  /* ---------- Credit score form ---------- */
  var cform = $("creditForm"), cstatus = $("creditStatus");
  if (cform) {
    var cErr = function (field, message) {
      var el = cform.querySelector('.err[data-for="' + field + '"]');
      var input = cform.elements[field];
      if (el) el.textContent = message || "";
      if (input && input.classList) input.classList.toggle("invalid", !!message);
    };
    cform.elements.cmobile.addEventListener("input", function (e) {
      e.target.value = e.target.value.replace(/\D/g, "").slice(0, 10);
    });
    cform.addEventListener("submit", function (e) {
      e.preventDefault();
      cstatus.textContent = ""; cstatus.className = "status";
      var name = cform.elements.cname.value.trim();
      var mobile = cform.elements.cmobile.value.trim();
      var ok = true;
      ["cname", "cmobile", "cconsent"].forEach(function (f) { cErr(f, ""); });
      if (name.length < 2) { cErr("cname", "Enter your full name."); ok = false; }
      if (!/^[6-9]\d{9}$/.test(mobile)) { cErr("cmobile", "Enter a 10-digit Indian mobile number starting with 6, 7, 8 or 9."); ok = false; }
      if (!cform.elements.cconsent.checked) { cErr("cconsent", "Tick this box to continue."); ok = false; }
      if (!ok) return;

      // Save the lead if a form service is set (does not block the credit score step)
      if (FORM_ENDPOINT) {
        fetch(FORM_ENDPOINT, {
          method: "POST",
          headers: { "Content-Type": "application/json", "Accept": "application/json" },
          body: JSON.stringify({ name: name, mobile: mobile, loanType: "Credit score check", amount: "" })
        }).then(function (res) {
          if (!res.ok && window.console) console.error("Credit form lead failed: HTTP " + res.status);
        }).catch(function (err) {
          if (window.console) console.error("Credit form lead failed:", err && err.message);
        });
      }

      if (CREDIT_SCORE_URL) {
        window.open(CREDIT_SCORE_URL, "_blank", "noopener");
        cstatus.className = "status ok";
        cstatus.textContent = "Opening the verification page. Enter the OTP there to see your score.";
      } else {
        var msg = "Credit score check request\nName: " + name + "\nMobile: " + mobile;
        openWhatsApp(msg, cstatus);
      }
    });
  }
})();
