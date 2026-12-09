(() => {
  "use strict";

  const form = document.getElementById("planner-form");
  const totals = document.getElementById("planner-totals");
  const status = document.getElementById("planner-status");
  const ai = document.getElementById("planner-ai");
  const explain = document.getElementById("planner-explain");
  const answer = document.getElementById("planner-answer");
  const language = document.getElementById("planner-language");
  const currency = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 });
  let plan;
  let request;

  function clearPlan() {
    request?.abort();
    request = undefined;
    plan = undefined;
    totals.hidden = true;
    ai.hidden = true;
    explain.disabled = false;
    answer.textContent = "";
    status.textContent = "Calculate to see your current monthly breakdown.";
  }

  form.addEventListener("input", clearPlan);

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    clearPlan();
    const values = new FormData(form);
    const number = (name) => Number(values.get(name));
    const goal = number("goal");
    const principal = number("principal");
    if ((goal > 0) !== (values.get("goalMonths") !== "")) {
      status.textContent = "Enter both the savings amount and timeline, or leave both blank.";
      return;
    }
    if (principal > 0 ? values.get("rate") === "" || values.get("tenure") === "" :
      values.get("rate") !== "" || values.get("tenure") !== "") {
      status.textContent = "Enter the loan amount, interest rate and tenure together, or leave all three blank.";
      return;
    }

    const beforeLoan = number("income") - number("expenses") - number("existing");
    const months = number("tenure");
    const monthlyRate = number("rate") / 1200;
    const emi = principal ? (monthlyRate ? principal * monthlyRate / -Math.expm1(-months * Math.log1p(monthlyRate)) : principal / months) : 0;
    const monthlyGoal = goal ? goal / number("goalMonths") : 0;
    const remaining = beforeLoan - emi - monthlyGoal;
    const round = (amount) => Math.round(amount * 100) / 100;
    plan = { beforeLoan: round(beforeLoan), emi: round(emi), monthlyGoal: round(monthlyGoal), remaining: round(remaining) };

    const rows = [
      ["Available before new EMI and savings", plan.beforeLoan],
      ["Estimated new car loan EMI", plan.emi],
      ["Required monthly savings", plan.monthlyGoal],
      ["Estimated balance after EMI and savings", plan.remaining]
    ];

    totals.replaceChildren(...rows.flatMap(([label, amount]) => {
      const term = document.createElement("dt");
      const value = document.createElement("dd");
      term.textContent = label;
      value.textContent = currency.format(amount);
      return [term, value];
    }));
    status.textContent = plan.remaining < 0 ? "Your proposed EMI and savings leave a monthly shortfall." :
      plan.remaining === 0 ? "Your plan uses the full monthly balance." : "Your plan leaves money in your monthly budget.";
    totals.hidden = false;
    ai.hidden = false;
  });

  language.addEventListener("change", () => {
    request?.abort();
    request = undefined;
    explain.disabled = false;
    answer.textContent = "";
  });

  explain.addEventListener("click", async () => {
    if (!plan || request) return;
    const controller = new AbortController();
    request = controller;
    explain.disabled = true;
    answer.textContent = "Preparing your explanation…";
    try {
      const response = await fetch("/api/financial-planner", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...plan, language: language.value }),
        signal: controller.signal
      });
      if (request !== controller) return;
      if (response.status === 503) {
        answer.textContent = "AI explanations are currently unavailable. Your calculated plan is ready above.";
      } else {
        if (!response.ok) throw new Error("Explanation unavailable");
        const result = await response.json();
        if (request === controller) answer.textContent = result.explanation;
      }
    } catch {
      if (request === controller) answer.textContent = "Could not load the AI explanation. Try again in a moment.";
    } finally {
      if (request === controller) {
        request = undefined;
        explain.disabled = false;
      }
    }
  });
})();
