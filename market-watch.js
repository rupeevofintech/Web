(() => {
  'use strict';
  const root = document.querySelector('main.mw');
  if (!root) return;

  const tradingView = 'https://www.tradingview.com';
  // Keep provider attribution and a direct source even if an embed is blocked.
  function mountWidget(host, type, config, source, label) {
    const box = document.createElement('div');
    box.className = 'tradingview-widget-container';
    const widget = document.createElement('div');
    widget.className = 'tradingview-widget-container__widget';
    const credit = document.createElement('div');
    credit.className = 'tradingview-widget-copyright';
    const link = document.createElement('a');
    link.href = tradingView + source;
    link.textContent = label + ' by TradingView';
    credit.append(link);
    const status = document.createElement('p');
    status.className = 'mw-widget-note';
    status.textContent = 'Connecting to TradingView…';
    const script = document.createElement('script');
    script.async = true;
    script.src = 'https://s3.tradingview.com/external-embedding/embed-widget-' + type + '.js';
    script.textContent = JSON.stringify({ locale: 'en', colorTheme: 'light', width: '100%', ...config });
    box.append(widget, credit);
    host.replaceChildren(status, box);
    let finished = false;
    function finish(loaded) {
      if (finished) return;
      finished = true;
      observer.disconnect();
      clearTimeout(timer);
      if (loaded) status.remove();
      else status.textContent = 'TradingView could not load here. Open the source links below.';
    }
    const observer = new MutationObserver(() => {
      const frame = box.querySelector('iframe');
      if (frame) {
        if (!frame.title) frame.title = label;
        finish(true);
      }
    });
    observer.observe(box, {childList:true, subtree:true});
    const timer = setTimeout(() => finish(false), 12000);
    script.addEventListener('error', () => finish(false), {once:true});
    box.append(script);
  }

  const groups = Array.from(root.querySelectorAll('.mw-list'));
  const navigation = Array.from(root.querySelectorAll('[data-group]'));
  let activeId;
  function showWatchlist(id) {
    const selected = groups.find(panel => panel.id === id);
    if (!selected || activeId === id) return;
    activeId = id;
    groups.forEach(panel => { panel.hidden = panel !== selected; });
    navigation.forEach(link => {
      if (link.hash === '#' + id) link.setAttribute('aria-current','true');
      else link.removeAttribute('aria-current');
    });
    const title = selected.querySelector('h3').textContent;
    document.querySelector('#chart-title').textContent = title + ' chart';
    const symbols = Array.from(selected.querySelectorAll('[data-symbol]'), link => ({
      s: link.dataset.symbol, d: link.querySelector('span').textContent
    }));
    mountWidget(document.querySelector('#market-chart'), 'market-overview', {
      height: 445, showChart: true, showSymbolLogo: true, showFloatingTooltip: true,
      dateRange: '3M', lineWidth: 2, tabs: [{title, symbols}]
    }, '/markets/stocks-india/', title);
  }
  navigation.forEach(link => link.addEventListener('click', event => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    showWatchlist(link.hash.slice(1));
    if (location.protocol !== 'file:') history.replaceState(null, '', link.hash);
  }));
  function readHash() {
    const hash = location.hash.slice(1);
    if (groups.some(panel => panel.id === hash)) showWatchlist(hash);
    else if (!activeId) showWatchlist(groups[0].id);
  }
  readHash();
  window.addEventListener('hashchange', readHash);

  const newsTopic = document.getElementById('mw-news-topic');
  const newsHost = document.getElementById('mw-news-widget');
  function showHeadlines() {
    const symbol = newsTopic.value;
    const label = newsTopic.selectedOptions[0].textContent + ' headlines';
    mountWidget(newsHost, 'timeline', {
      feedMode: 'symbol', symbol, displayMode: 'regular', height: 430, isTransparent: false
    }, '/symbols/' + symbol.replace(':', '-') + '/news/', label);
  }
  newsTopic.parentElement.hidden = false;
  newsTopic.addEventListener('change', showHeadlines);
  if ('IntersectionObserver' in window) {
    const newsObserver = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        newsObserver.disconnect();
        if (!newsHost.childElementCount) showHeadlines();
      }
    }, {rootMargin: '300px'});
    newsObserver.observe(newsHost);
  } else {
    showHeadlines();
  }

  function loadOnOpen(id, type, config, source, label) {
    const details = document.getElementById(id);
    function openWidget() {
      if (!details.open) return;
      details.removeEventListener('toggle', openWidget);
      mountWidget(details.querySelector('div'), type, config, source, label);
    }
    details.addEventListener('toggle', openWidget);
    openWidget();
  }
  loadOnOpen('screener', 'screener', {
    market: 'india', defaultScreen: 'most_capitalized', defaultColumn: 'overview', showToolbar: true, height: 480
  }, '/screener/', 'Stock screener');
  loadOnOpen('events', 'events', {
    countryFilter: 'in', importanceFilter: '0,1', height: 400, isTransparent: false
  }, '/economic-calendar/', 'Economic calendar');

  async function refreshIndicators() {
    const cards = Array.from(root.querySelectorAll('[data-series]'));
    const series = cards.map(card => card.dataset.series).join(';');
    const endpoint = 'https://api.worldbank.org/v2/country/IND/indicator/' + series + '?source=2&format=json&mrnev=2&per_page=100';
    const status = document.querySelector('#economy-status');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch(endpoint, {signal:controller.signal, credentials:'omit'});
      if (!response.ok) throw new Error('World Bank response unavailable');
      const data = await response.json();
      if (!Array.isArray(data[1])) throw new Error('No observations');
      let refreshed = 0;
      for (const card of cards) {
        const year = card.querySelector('[data-year]');
        const rows = data[1].filter(row => row && row.countryiso3code === 'IND' &&
          row.indicator?.id === card.dataset.series && Number.isFinite(row.value) &&
          /^\d{4}$/.test(row.date) && Number(row.date) >= Number(year.textContent));
        rows.sort((a,b) => Number(b.date) - Number(a.date));
        if (!rows.length) continue;
        const {value,date} = rows[0];
        const format = card.dataset.format;
        let display;
        if (format === 'trillion') display = 'US$' + (value / 1e12).toFixed(2) + 'tn';
        else if (format === 'dollars') display = 'US$' + value.toLocaleString('en-IN',{maximumFractionDigits:1,minimumFractionDigits:1});
        else display = value.toFixed(1) + '%';
        card.querySelector('[data-value]').textContent = display;
        year.textContent = date;
        refreshed++;
      }
      if (!refreshed) throw new Error('No recent observations');
      status.textContent = refreshed === cards.length
        ? 'World Bank annual observations. Each card shows the latest available year returned for that series.'
        : 'Some annual series were refreshed from the World Bank. Other cards retain their dated snapshot.';
    } catch {
      status.textContent = 'The World Bank feed is unavailable or has no newer observations. Showing the dated annual snapshot.';
    } finally {
      clearTimeout(timeout);
    }
  }
  refreshIndicators();

  const form = document.getElementById('emi-scenario');
  const formatRupees = new Intl.NumberFormat('en-IN', {style:'currency', currency:'INR', maximumFractionDigits:0, minimumFractionDigits:0});
  form.querySelector('button').hidden = false;
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    const amount = form.elements.amount.valueAsNumber;
    const years = form.elements.years.valueAsNumber;
    const start = form.elements.rate.valueAsNumber;
    const months = years * 12;
    document.querySelectorAll('#emi-rows tr').forEach((row, i) => {
      const rate = start + (i - 1) * 0.5;
      const monthly = rate / 1200;
      const payment = monthly === 0 ? amount / months : amount * monthly / -Math.expm1(-months * Math.log1p(monthly));
      row.querySelector('[data-rate]').textContent = rate.toFixed(2) + '%';
      row.querySelector('[data-emi]').textContent = formatRupees.format(payment);
    });
    document.querySelector('#emi-status').textContent = 'Estimates for ' + formatRupees.format(amount) + ' over ' + years + (years === 1 ? ' year.' : ' years.');
  });
})();
