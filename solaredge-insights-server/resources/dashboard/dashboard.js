const main = document.querySelector('main');
const nav = document.querySelector('nav');
const content = document.querySelector('#content');
const tip = document.querySelector('#tip');

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const kWh = (value) =>
  value === null ? '' : `${value.toLocaleString('en-AU', { maximumFractionDigits: value < 100 ? 1 : 0 })} kWh`;
const dollars = (value) =>
  value === null ? '' : value.toLocaleString('en-AU', { style: 'currency', currency: 'AUD' }).replace('A$', '$');
const percent = (part, whole) => (whole > 0 ? `${Math.round((100 * part) / whole)}%` : 'No data');

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function svg(tag, attributes = {}, text = '') {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  node.textContent = text;
  return node;
}

function label(key) {
  if (key.length > 10) return key.slice(11, 16);
  const [year, month, day] = key.split('-');
  return [day && Number(day), month && MONTHS[month - 1], year].filter(Boolean).join(' ');
}

function shortLabel(key) {
  if (key.length > 10) return key.slice(11, 16);
  if (key.length === 10) return String(Number(key.slice(8)));
  return key.endsWith('-01') || !main.dataset.period ? label(key) : MONTHS[key.slice(5) - 1];
}

function showTip(target, title, rows, note) {
  tip.replaceChildren(
    el('strong', { textContent: title }),
    ...rows.map(({ name, color, text }) => {
      const line = el('span', { className: 'line' });
      line.style.background = color ?? 'transparent';
      return el(
        'div',
        { className: 'row' },
        line,
        el('strong', { textContent: text }),
        el('span', { textContent: name }),
      );
    }),
    ...(note ? [el('div', { className: 'muted', textContent: note })] : []),
  );
  tip.hidden = false;
  const mark = target.getBoundingClientRect();
  const left = Math.min(mark.right + 10, innerWidth - tip.offsetWidth - 8);
  tip.style.left = `${Math.max(8, left < mark.right ? mark.left - tip.offsetWidth - 10 : left)}px`;
  tip.style.top = `${Math.max(8, Math.min(mark.top + 10, innerHeight - tip.offsetHeight - 8))}px`;
}

function interactive(node, title, rows, note, onSelect) {
  const show = () => showTip(node, title, rows, note);
  const hide = () => (tip.hidden = true);
  node.setAttribute('tabindex', '0');
  node.setAttribute('role', onSelect ? 'button' : 'img');
  node.setAttribute(
    'aria-label',
    [title, ...rows.map(({ name, text }) => `${name} ${text}`), note].filter(Boolean).join(', '),
  );
  node.addEventListener('pointerenter', show);
  node.addEventListener('focus', show);
  node.addEventListener('pointerleave', hide);
  node.addEventListener('blur', hide);
  if (!onSelect) return;
  node.classList.add('drill');
  node.addEventListener('click', onSelect);
  node.addEventListener('keydown', ({ key }) => key === 'Enter' && onSelect());
}

function niceTicks(min, max) {
  const span = max - min || 1;
  const power = 10 ** Math.floor(Math.log10(span / 4));
  const step = [1, 2, 5, 10].map((factor) => factor * power).find((size) => span / size <= 5);
  const ticks = [];
  for (let index = Math.floor(min / step); index <= Math.ceil(max / step); index++) ticks.push(index * step);
  return ticks;
}

const tickText = (value) => value.toLocaleString('en-AU', { maximumFractionDigits: 2 });

function bar(x, width, from, to, rounded) {
  const height = Math.abs(to - from);
  if (!rounded) return `M${x},${from}H${x + width}V${to}H${x}Z`;
  const r = Math.min(4, width / 2, height);
  const inner = to + (to < from ? r : -r);
  return `M${x},${from}V${inner}Q${x},${to} ${x + r},${to}H${x + width - r}Q${x + width},${to} ${x + width},${inner}V${from}Z`;
}

const PLOT = { height: 220, left: 46, top: 22, bottom: 24 };

function frame(width, ticks, unit) {
  const chart = svg('svg', { viewBox: `0 0 ${width} ${PLOT.height}`, height: PLOT.height });
  const bottom = PLOT.height - PLOT.bottom;
  const y = (value) => bottom - ((value - ticks[0]) / (ticks.at(-1) - ticks[0])) * (bottom - PLOT.top);
  for (const tick of ticks) {
    const stroke = tick === 0 ? 'var(--axis)' : 'var(--grid)';
    chart.append(svg('line', { x1: PLOT.left, x2: width, y1: y(tick), y2: y(tick), stroke }));
    chart.append(svg('text', { x: PLOT.left - 8, y: y(tick) + 4, 'text-anchor': 'end' }, tickText(tick)));
  }
  chart.append(svg('text', { x: PLOT.left - 8, y: 8, 'text-anchor': 'end' }, unit));
  return { chart, y, bottom };
}

// `stacked` puts the series of an item on top of each other; otherwise they stand side by side.
function columns(width, { items, series, unit, format, stacked, title, tick, note, onSelect }) {
  const values = items.map((item) => series.map(({ value }) => value(item) ?? 0));
  const sum = (list) => list.reduce((total, value) => total + value, 0);
  const highs = values.map((list) => (stacked ? sum(list.filter((value) => value > 0)) : Math.max(...list)));
  const lows = values.map((list) => (stacked ? sum(list.filter((value) => value < 0)) : Math.min(...list)));
  const { chart, y, bottom } = frame(width, niceTicks(Math.min(0, ...lows), Math.max(0, ...highs)), unit);
  const slot = (width - PLOT.left) / items.length;
  const count = stacked ? 1 : series.length;
  const thickness = Math.max(1, Math.min(24, (slot * 0.72) / count));
  const gap = thickness > 5 ? 2 : thickness > 2 ? 1 : 0;
  const every = Math.ceil(items.length / Math.floor((width - PLOT.left) / 62));

  items.forEach((item, index) => {
    const left = PLOT.left + slot * index;
    const start = left + (slot - thickness * count) / 2;
    let up = 0;
    let down = 0;
    series.forEach(({ color }, position) => {
      const value = values[index][position];
      if (value === 0) return;
      const base = stacked ? (value > 0 ? up : down) : 0;
      if (value > 0) up = base + value;
      else down = base + value;
      const from = y(base) - (stacked && base !== 0 ? Math.sign(value) * gap : 0);
      const to = y(base + value);
      if (Math.abs(y(base) - to) <= gap) return;
      const last = !stacked || !values[index].slice(position + 1).some((other) => other * value > 0);
      const x = start + (stacked ? 0 : position * thickness + (position ? gap : 0));
      const path = bar(x, thickness - (stacked || !position ? 0 : gap), from, to, last);
      chart.append(svg('path', { d: path, fill: color }));
    });
    if (index % every === 0) {
      chart.append(svg('text', { x: left + slot / 2, y: PLOT.height - 6, 'text-anchor': 'middle' }, tick(item)));
    }
    const hit = svg('rect', { class: 'hit', x: left, y: PLOT.top, width: slot, height: bottom - PLOT.top });
    const rows = series
      .filter(({ value }) => value(item) !== null)
      .map(({ name, color, value }) => ({ name, color, text: format(value(item)) }));
    if (stacked && series.length > 1) rows.push({ name: 'Total', text: format(sum(values[index])) });
    interactive(hit, title(item), rows, note?.(item), onSelect && (() => onSelect(item)));
    chart.append(hit);
  });
  return chart;
}

function scatter(width, { items, x, y, xName, yName, title, unit }) {
  const xTicks = niceTicks(0, Math.max(...items.map(x)));
  const scale = frame(width, niceTicks(Math.min(0, ...items.map(y)), Math.max(...items.map(y))), unit);
  const xAt = (value) => PLOT.left + 10 + (value / xTicks.at(-1)) * (width - PLOT.left - 30);
  for (const tick of xTicks) {
    scale.chart.append(
      svg('text', { x: xAt(tick), y: PLOT.height - 6, 'text-anchor': 'middle' }, `$${tickText(tick)}`),
    );
  }
  for (const item of items) {
    const [cx, cy] = [xAt(x(item)), scale.y(y(item))];
    const dot = svg('circle', { cx, cy, r: 5, fill: 'var(--bill)', stroke: 'var(--surface)', 'stroke-width': 2 });
    const hit = svg('circle', { class: 'hit', cx, cy, r: 13 });
    interactive(hit, title(item), [
      { name: yName, color: 'var(--bill)', text: dollars(y(item)) },
      { name: xName, text: dollars(x(item)) },
    ]);
    scale.chart.append(dot, hit);
  }
  return scale.chart;
}

function table(headings, rows) {
  const row = (cells, tag) =>
    el(
      'tr',
      {},
      ...cells.map((cell) =>
        el(tag, { textContent: cell, className: tag === 'td' && /^[A-Z]/i.test(cell) ? 'text' : '' }),
      ),
    );
  return el(
    'details',
    {},
    el('summary', { textContent: 'Table' }),
    el(
      'div',
      { className: 'scroll' },
      el('table', {}, el('thead', {}, row(headings, 'th')), el('tbody', {}, ...rows.map((cells) => row(cells, 'td')))),
    ),
  );
}

const drawings = [];

function card({ heading, text, series = [], wide, draw, data }) {
  const legend = el(
    'div',
    { className: 'legend' },
    ...series.map(({ name, color }) => {
      const key = el('span', { className: 'key' });
      key.style.background = color;
      return el('span', {}, key, name);
    }),
  );
  const plot = el('div');
  drawings.push(() => plot.replaceChildren(draw(plot.clientWidth)));
  return el(
    'section',
    { className: wide ? 'card wide' : 'card' },
    el('h2', { textContent: heading }),
    el('p', { className: 'muted', textContent: text }),
    ...(series.length > 1 || series[0]?.field === 'estimatedSaving' ? [legend] : []),
    plot,
    ...(data ? [data] : []),
  );
}

function energyCard(insights, { unit, format, ...options }) {
  const { buckets, period } = insights;
  const series = options.series
    .filter(({ field }) => buckets.some((bucket) => bucket[field] !== 0))
    .map((entry) => ({ ...entry, value: (bucket) => bucket[entry.field] }));
  if (series.length === 0) return '';
  const chart = {
    items: buckets,
    series,
    unit,
    format,
    stacked: true,
    title: ({ key }) => label(key),
    tick: ({ key }) => shortLabel(key),
    note: ({ days, daysWithoutReadings }) =>
      daysWithoutReadings > 0 && `${daysWithoutReadings} of ${days} days have no readings`,
    onSelect: period?.length === 10 ? null : ({ key }) => load(key),
  };
  return card({
    ...options,
    series,
    draw: (width) => columns(width, chart),
    data: table(
      ['Period', ...series.map(({ name }) => name), 'Days without readings'],
      buckets.map((bucket) => [
        label(bucket.key),
        ...series.map(({ value }) => format(value(bucket))),
        bucket.daysWithoutReadings,
      ]),
    ),
  });
}

function correlation(points) {
  const mean = (list) => list.reduce((sum, value) => sum + value, 0) / list.length;
  const [mx, my] = [mean(points.map(([x]) => x)), mean(points.map(([, y]) => y))];
  const spread = (list) => Math.sqrt(list.reduce((sum, value) => sum + value ** 2, 0));
  const [dx, dy] = [points.map(([x]) => x - mx), points.map(([, y]) => y - my)];
  return dx.reduce((sum, value, index) => sum + value * dy[index], 0) / (spread(dx) * spread(dy));
}

function relation(r) {
  const size = Math.abs(r) > 0.7 ? 'strong' : Math.abs(r) > 0.4 ? 'moderate' : 'weak';
  if (size === 'weak') return `The link is weak (correlation ${r.toFixed(2)}).`;
  return `When solar saves more per day, the bill per day is ${r < 0 ? 'lower' : 'higher'}. The link is ${size} (correlation ${r.toFixed(2)}).`;
}

function billCards(bills) {
  const title = ({ retailer, startDate, endDate }) => `${retailer}, ${label(startDate)} to ${label(endDate)}`;
  const measured = (field) => (bill) => (bill.daysWithoutReadings === bill.days ? null : bill[field]);
  const saving = measured('saving');
  const withoutSolar = (bill) => (bill.amount === null || saving(bill) === null ? null : bill.amount + bill.saving);
  const complete = ({ daysWithoutReadings, daysWithoutRate }) => daysWithoutReadings + daysWithoutRate === 0;
  const note = (bill) =>
    [
      bill.daysWithoutReadings > 0 && `${bill.daysWithoutReadings} of ${bill.days} days have no readings.`,
      bill.daysWithoutRate > 0 && `${bill.daysWithoutRate} days have no rate.`,
      bill.note && `${bill.note}.`,
    ]
      .filter(Boolean)
      .join(' ');
  const tick = ({ startDate }) => `${MONTHS[startDate.slice(5, 7) - 1]} ${startDate.slice(2, 4)}`;
  const data = table(
    [
      'Bill',
      'Amount',
      'Solar savings',
      'Without solar',
      'Grid, billed',
      'Grid, measured',
      'Export, billed',
      'Export, measured',
      'Days without readings',
    ],
    bills.map((bill) => [
      title(bill),
      dollars(bill.amount),
      dollars(saving(bill)),
      dollars(withoutSolar(bill)),
      kWh(bill.billedImport),
      kWh(measured('gridImport')(bill)),
      kWh(bill.billedFeedIn),
      kWh(measured('solarToGrid')(bill)),
      bill.daysWithoutReadings,
    ]),
  );

  const cards = [];
  const priced = bills.filter(({ amount }) => amount !== null);
  if (priced.length > 0) {
    const series = [
      { name: 'Your bill', color: 'var(--bill)', value: ({ amount }) => amount },
      {
        name: 'Without solar (bill + savings)',
        color: 'var(--context)',
        value: withoutSolar,
      },
    ];
    cards.push(
      card({
        heading: 'Your bills, with and without solar',
        text: 'A bill below zero is a credit. A day without readings makes the grey bar too low. A bill with no readings at all has no grey bar.',
        wide: true,
        series,
        draw: (width) => columns(width, { items: priced, series, unit: '$', format: dollars, title, tick, note }),
        data,
      }),
    );
  }

  const compared = priced.filter(complete);
  if (compared.length > 2) {
    const perDay = (field) => (bill) => bill[field] / bill.days;
    const [x, y] = [perDay('saving'), perDay('amount')];
    cards.push(
      card({
        heading: 'Do savings lower the bill?',
        text: `Each dot is one bill with complete readings (${compared.length}). Up: bill per day. Right: savings per day. ${relation(correlation(compared.map((bill) => [x(bill), y(bill)])))}`,
        draw: (width) =>
          scatter(width, { items: compared, x, y, xName: 'Savings per day', yName: 'Bill per day', title, unit: '$' }),
      }),
    );
  }

  const metered = bills.filter((bill) => bill.billedImport !== null && complete(bill));
  if (metered.length > 0) {
    const series = [
      { name: 'On the bill', color: 'var(--bill)', value: ({ billedImport }) => billedImport },
      { name: 'Measured at home', color: 'var(--context)', value: ({ gridImport }) => gridImport },
    ];
    cards.push(
      card({
        heading: 'Does the bill match the meter?',
        text: 'Grid energy in kWh, for the bills that state it and have complete readings.',
        series,
        draw: (width) => columns(width, { items: metered, series, unit: 'kWh', format: kWh, title, tick, note }),
      }),
    );
  }
  return cards;
}

function tile(name, value, text) {
  return el(
    'div',
    { className: 'card' },
    el('span', { className: 'muted', textContent: name }),
    el('strong', { textContent: value }),
    el('span', { className: 'muted', textContent: text }),
  );
}

const lifetimeFigure = el('div', { className: 'headline' });

function figure(name, value, text = '') {
  return el(
    'div',
    {},
    el('p', { className: 'muted', textContent: name }),
    el('p', { className: 'hero', textContent: value }),
    el('p', { className: 'muted', textContent: text }),
  );
}

function savedIn({ solarSaving, batterySaving, feedInSaving }) {
  return solarSaving + batterySaving + feedInSaving;
}

function savedFigure(name, { totals, estimates, buckets }) {
  const estimated = sumOf(estimates, 'saving');
  const keys = buckets.filter(({ estimatedSaving }) => estimatedSaving).map(({ key }) => label(key));
  const span = keys.length > 1 ? ` between ${keys[0]} and ${keys.at(-1)}` : '';
  const days = sumOf(estimates, 'days');
  const measured = savedIn(totals);
  const part = measured === 0 ? 'This' : `About ${dollars(estimated)} of this`;
  const disclaimer = `${part} is an estimate, not a measurement, for ${days} ${days === 1 ? 'day' : 'days'} without hourly readings${span}.`;
  return figure(name, dollars(measured + estimated), estimates.length > 0 ? disclaimer : '');
}

const ESTIMATED_DAYS = {
  solar: 'before the battery',
  solarFreeHours: 'before the battery, with free hours in the plan',
  battery: 'with the battery',
};

const sumOf = (items, field) => items.reduce((sum, item) => sum + item[field], 0);

function accuracy({ days, measured, estimated, errorPerDay }) {
  if (days === 0) return '';
  const error = estimated / measured - 1;
  const total =
    Math.abs(error) < 0.01
      ? 'less than 1% wrong in total'
      : `${percent(Math.abs(error), 1)} too ${error < 0 ? 'low' : 'high'} in total`;
  return ` On ${days} similar days that have readings, the method was ${total}, and wrong by about ${dollars(errorPerDay)} on a single day.`;
}

function estimateCard(estimates) {
  return el(
    'section',
    { className: 'card wide' },
    el('h2', { textContent: 'Estimated savings of days without readings' }),
    el('p', { className: 'hero', textContent: dollars(sumOf(estimates, 'saving')) }),
    el('p', {
      className: 'muted',
      textContent:
        'These days have daily totals but no readings by the hour. The hours come from the most similar days. The savings at the top of the page include this estimate.',
    }),
    ...estimates.map(({ name, days, saving, test }) =>
      el('p', {
        className: 'muted',
        textContent: `${days} days ${ESTIMATED_DAYS[name]}: ${dollars(saving)}.${accuracy(test)}`,
      }),
    ),
  );
}

function carCard({ own, freeGrid, paidGrid, cost, costAtReference, petrolCost, petrol, daysWithoutReadings }) {
  const charged = own + freeGrid + paidGrid;
  const distance = petrol && `${Math.round((100 * charged) / petrol.electricCar.kWhPer100Km).toLocaleString()} km`;
  const figures = [
    petrol &&
      figure(
        'Saved compared with petrol',
        dollars(petrolCost - cost),
        `${distance} in the ${petrol.electricCar.name} at ${petrol.electricCar.kWhPer100Km} kWh/100 km. A ${petrol.petrolCar.name} at ${petrol.petrolCar.litresPer100Km} L/100 km would use petrol for ${dollars(petrolCost)}.`,
      ),
    figure(
      'Saved by charging at a cheap time',
      dollars(costAtReference - cost),
      `At the 18:00 price the charging would cost ${dollars(costAtReference)}.`,
    ),
  ].filter(Boolean);
  const lines = [
    charged > 0
      ? `The car took ${kWh(charged)}: ${percent(freeGrid, charged)} from the grid in the free hours, ${percent(own, charged)} from your panels and battery, ${percent(paidGrid, charged)} from the grid at a price. This cost about ${dollars(cost)}, with the feed-in credit that you did not get.`
      : 'The charger measured no charging.',
    'Only charging at home counts. These savings overlap with each other and with the solar and battery savings, so do not add them.',
    daysWithoutReadings > 0 && `${daysWithoutReadings} days have no charger readings and are not counted.`,
  ].filter(Boolean);
  return el(
    'section',
    { className: 'card wide' },
    el('h2', { textContent: 'Charging the car' }),
    el('div', { className: 'headline' }, ...figures),
    ...lines.map((textContent) => el('p', { className: 'muted', textContent })),
  );
}

function breakEvenFigure({ cost, saved, savingPerDay, date }, daysNotCounted) {
  const value = saved >= cost ? 'Reached' : date ? label(date.slice(0, 7)) : 'Unknown';
  const text = `${percent(saved, cost)} of ${dollars(cost)} saved, now about ${dollars(savingPerDay)} a day.`;
  const gap = daysNotCounted > 0 ? ` ${daysNotCounted} days are not counted, so it can be earlier.` : '';
  return figure('Estimated break-even', value, text + gap);
}

function renderLifetime(insights) {
  const { buckets, breakEven, estimates, daysWithoutReadings, daysWithoutRate } = insights;
  lifetimeFigure.replaceChildren(savedFigure(`Lifetime savings, since ${label(buckets[0].key)}`, insights));
  if (breakEven)
    lifetimeFigure.append(breakEvenFigure(breakEven, daysWithoutReadings + daysWithoutRate - sumOf(estimates, 'days')));
}

function gridText({ gridImport, freeGridImport, gridCost }) {
  const cost = `about ${dollars(gridCost)} without supply charges`;
  if (freeGridImport === 0) return `Bought for ${cost}`;
  return `${kWh(freeGridImport)} free, ${kWh(gridImport - freeGridImport)} bought for ${cost}`;
}

function render(insights) {
  const { totals, days, daysWithoutReadings, daysWithoutRate, batteryDays, bills, estimates, car } = insights;
  const home = totals.solarToHome + totals.batteryToHome + totals.gridToHome;
  const own = totals.solarToHome + totals.batteryToHome;
  const solar = totals.solarToHome + totals.solarToBattery + totals.solarToGrid;
  const notes = [
    daysWithoutReadings > 0 &&
      `${daysWithoutReadings} of ${days} days have no readings. The energy totals do not include them.${estimates.length > 0 ? ` The savings include an estimate for ${sumOf(estimates, 'days')} of them.` : ''}`,
    daysWithoutRate > 0 && `${daysWithoutRate} days have no electric rate, so they show no savings.`,
    batteryDays === 0 && 'There are no battery readings in this period.',
  ].filter(Boolean);

  drawings.length = 0;
  content.replaceChildren(
    el(
      'div',
      { className: 'headline' },
      ...(insights.period ? [savedFigure(`Saved, ${label(insights.period)}`, insights)] : []),
      lifetimeFigure,
    ),
    el(
      'div',
      { className: 'tiles' },
      tile('Home use', kWh(home), `${percent(own, home)} from your panels and battery`),
      tile('Solar produced', kWh(solar), `${percent(solar - totals.solarToGrid, solar)} kept, the rest sold`),
      tile('From the grid', kWh(totals.gridImport), gridText(totals)),
      tile('Sold to the grid', kWh(totals.solarToGrid), `${dollars(totals.feedInSaving)} feed-in credit`),
    ),
    el('ul', { id: 'notes' }, ...notes.map((textContent) => el('li', { textContent }))),
    el(
      'div',
      { className: 'charts' },
      energyCard(insights, {
        heading: 'Where the electricity in your home came from',
        text: insights.period?.length === 10 ? 'Per hour' : 'Select a bar to look closer.',
        wide: true,
        unit: 'kWh',
        format: kWh,
        series: [
          { name: 'Solar panels', color: 'var(--solar)', field: 'solarToHome' },
          { name: 'Battery', color: 'var(--battery)', field: 'batteryToHome' },
          { name: 'Grid', color: 'var(--mains)', field: 'gridToHome' },
        ],
      }),
      energyCard(insights, {
        heading: 'Where your solar energy went',
        text: 'Everything that the panels produced.',
        unit: 'kWh',
        format: kWh,
        series: [
          { name: 'Used at home', color: 'var(--solar)', field: 'solarToHome' },
          { name: 'Into the battery', color: 'var(--battery)', field: 'solarToBattery' },
          { name: 'Sold to the grid', color: 'var(--mains)', field: 'solarToGrid' },
        ],
      }),
      energyCard(insights, {
        heading: 'What you saved',
        text: 'Grid energy that you did not buy, and feed-in credit.',
        unit: '$',
        format: dollars,
        series: [
          { name: 'Solar used at home', color: 'var(--solar)', field: 'solarSaving' },
          { name: 'Battery', color: 'var(--battery)', field: 'batterySaving' },
          { name: 'Feed-in credit', color: 'var(--mains)', field: 'feedInSaving' },
          { name: 'Estimate', color: 'var(--context)', field: 'estimatedSaving' },
        ],
      }),
      ...(car ? [carCard(car)] : []),
      ...(estimates.length > 0 ? [estimateCard(estimates)] : []),
      ...billCards(bills),
    ),
  );
  for (const draw of drawings) draw();
}

function neighbour(period, step) {
  const date = new Date(`${`${period}-01-01`.slice(0, 10)}T00:00:00Z`);
  if (period.length === 4) date.setUTCFullYear(date.getUTCFullYear() + step);
  if (period.length === 7) date.setUTCMonth(date.getUTCMonth() + step);
  if (period.length === 10) date.setUTCDate(date.getUTCDate() + step);
  return date.toISOString().slice(0, period.length);
}

function renderNav({ period, years }) {
  const choice = (text, value, pressed) => {
    const button = el('button', { textContent: text, onclick: () => load(value) });
    button.setAttribute('aria-pressed', pressed);
    return button;
  };
  nav.replaceChildren(
    choice('All', null, !period),
    ...years.map((year) => choice(year, year, period?.startsWith(year) ?? false)),
  );
  if (!period || period.length === 4) return;
  const move = (text, name, step) => {
    const value = neighbour(period, step);
    const button = el('button', { textContent: text, title: name, onclick: () => load(value) });
    button.disabled = !years.includes(value.slice(0, 4));
    return button;
  };
  const up = period.length === 10 ? period.slice(0, 7) : period.slice(0, 4);
  nav.append(
    el(
      'span',
      { className: 'step' },
      el('button', { textContent: `Back to ${label(up)}`, onclick: () => load(up) }),
      move('‹', 'Previous', -1),
      el('strong', { textContent: label(period) }),
      move('›', 'Next', 1),
    ),
  );
}

let request = 0;

async function fetchInsights(period) {
  const response = await fetch(`/insights${period ? `?${new URLSearchParams({ period })}` : ''}`);
  const body = await response.json();
  if (!response.ok) throw new Error(body.message ?? body.errors?.[0]?.message ?? 'The server sent an error');
  return body;
}

async function show() {
  const current = ++request;
  const period = location.hash.slice(1);
  main.setAttribute('aria-busy', 'true');
  tip.hidden = true;
  try {
    const body = await fetchInsights(period);
    if (current !== request) return;
    main.dataset.period = period;
    renderNav(body);
    render(body);
    if (!period) renderLifetime(body);
  } catch (error) {
    if (current === request) content.replaceChildren(el('p', { textContent: error.message }));
  } finally {
    if (current === request) main.setAttribute('aria-busy', 'false');
  }
}

function load(period) {
  location.hash = period ?? '';
}

addEventListener('hashchange', show);
new ResizeObserver(() => drawings.forEach((draw) => draw())).observe(main);
await show();
// A page that opens on one period gets the lifetime savings after it, because they take longer to calculate.
if (!lifetimeFigure.hasChildNodes()) await fetchInsights().then(renderLifetime, () => {});
