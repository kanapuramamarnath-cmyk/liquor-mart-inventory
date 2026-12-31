
import React from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';
import { supabase } from './supabase';

const money = (n) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2
  }).format(n || 0);

function getToday() {
  const now = new Date();
  const local = new Date(
    now.getTime() - now.getTimezoneOffset() * 60000
  );
  return local.toISOString().slice(0, 10);
}

function previousDate(date) {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() - 1);
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0')
  ].join('-');
}

function bottlesToCasesAndLoose(total, typ) {
  const bottles = Number(total || 0);
  return {
    cases: Math.floor(bottles / typ),
    loose: bottles % typ
  };
}

function App() {
  const [date, setDate] = React.useState('2026-11-30');

  const [products, setProducts] = React.useState([]);
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [dbError, setDbError] = React.useState('');
  const [successMessage, setSuccessMessage] = React.useState('');

  const [brand, setBrand] = React.useState('');
  const [name, setName] = React.useState('');
  const [category, setCategory] = React.useState('Whisky');
  const [bottleSize, setBottleSize] = React.useState('750');
  const [typ, setTyp] = React.useState(12);
  const [mrp, setMrp] = React.useState('');

  const [rows, setRows] = React.useState({});
  const [tab, setTab] = React.useState('audit');

  // Load products and their MRP applicable on the selected date.
  const loadProducts = async () => {
    const { data, error } = await supabase
      .from('product')
      .select(`
        id,
        product_name,
        category,
        bottle_size_ml,
        bottles_per_case,
        active,
        brand(id,name),
        product_mrp_history(
          mrp_per_bottle,
          effective_from,
          effective_to
        )
      `)
      .eq('active', true)
      .order('product_name');

    if (error) throw error;

    const mapped = (data || []).map((p) => {
      const history = (p.product_mrp_history || [])
        .filter((h) =>
          h.effective_from <= date &&
          (!h.effective_to || h.effective_to >= date)
        )
        .sort((a, b) =>
          b.effective_from.localeCompare(a.effective_from)
        );

      const brandData = Array.isArray(p.brand)
        ? p.brand[0]
        : p.brand;

      return {
        id: p.id,
        brand: brandData?.name || '',
        name: p.product_name,
        category: p.category || 'Other',
        bottleSize: p.bottle_size_ml,
        typ: p.bottles_per_case,
        mrp: Number(history[0]?.mrp_per_bottle || 0),
        active: p.active
      };
    });

    setProducts(mapped);
    return mapped;
  };

  // Load opening, incoming and closing stock from database.
  const loadDailyAudit = async () => {
    setLoading(true);
    setDbError('');
    setSuccessMessage('');

    try {
      const priorDate = previousDate(date);

      const [productList, openingResult, receiptResult, closingResult] =
        await Promise.all([
          loadProducts(),

          supabase
            .from('daily_closing_stock')
            .select('product_id, closing_bottles')
            .eq('business_date', priorDate),

          supabase
            .from('stock_receipt')
            .select('product_id, cases, loose_bottles')
            .eq('business_date', date),

          supabase
            .from('daily_closing_stock')
            .select('product_id, closing_bottles, mrp_snapshot')
            .eq('business_date', date)
        ]);

      if (openingResult.error) throw openingResult.error;
      if (receiptResult.error) throw receiptResult.error;
      if (closingResult.error) throw closingResult.error;

      const openingMap = {};
      const incomingMap = {};
      const closingMap = {};

      (openingResult.data || []).forEach((item) => {
        openingMap[item.product_id] =
          Number(item.closing_bottles || 0);
      });

      (receiptResult.data || []).forEach((item) => {
        const id = item.product_id;

        if (!incomingMap[id]) incomingMap[id] = 0;

        incomingMap[id] +=
          Number(item.cases || 0) *
          (productList.find((p) => p.id === id)?.typ || 0) +
          Number(item.loose_bottles || 0);
      });

      (closingResult.data || []).forEach((item) => {
        closingMap[item.product_id] = {
          bottles: Number(item.closing_bottles || 0),
          mrp: Number(item.mrp_snapshot || 0)
        };
      });

      const loadedRows = {};

      productList.forEach((p) => {
        const opening = openingMap[p.id] || 0;
        const incoming = incomingMap[p.id] || 0;
        const closing = closingMap[p.id]?.bottles || 0;

        const o = bottlesToCasesAndLoose(opening, p.typ);
        const i = bottlesToCasesAndLoose(incoming, p.typ);
        const c = bottlesToCasesAndLoose(closing, p.typ);

        loadedRows[p.id] = {
          oc: o.cases,
          ol: o.loose,
          ic: i.cases,
          il: i.loose,
          cc: c.cases,
          cl: c.loose
        };

        // Use saved MRP snapshot when available for this day's closing.
        if (closingMap[p.id]?.mrp > 0) {
          p.closingMrp = closingMap[p.id].mrp;
        } else {
          p.closingMrp = p.mrp;
        }
      });

      setRows(loadedRows);
      setProducts([...productList]);

    } catch (error) {
      setDbError(
        error.message || 'Unable to load daily audit from Supabase.'
      );
      setRows({});
    } finally {
      setLoading(false);
    }
  };

  // Reload whenever selected date changes.
  React.useEffect(() => {
    loadDailyAudit();
  }, [date]);

  // Add product to Supabase.
  const addProduct = async () => {
    setDbError('');
    setSuccessMessage('');

    if (
      !brand.trim() ||
      !name.trim() ||
      !bottleSize ||
      Number(bottleSize) <= 0 ||
      !Number.isInteger(Number(typ)) ||
      Number(typ) <= 0 ||
      mrp === '' ||
      !Number.isFinite(Number(mrp)) ||
      Number(mrp) < 0
    ) {
      setDbError('Please enter valid details in all product fields.');
      return;
    }

    setSaving(true);

    try {
      const { data: brandData, error: brandError } =
        await supabase
          .from('brand')
          .upsert(
            { name: brand.trim(), active: true },
            { onConflict: 'name' }
          )
          .select('id')
          .single();

      if (brandError) throw brandError;

      const { data: productData, error: productError } =
        await supabase
          .from('product')
          .insert({
            brand_id: brandData.id,
            product_name: name.trim(),
            category,
            bottle_size_ml: Number(bottleSize),
            bottles_per_case: Number(typ),
            active: true
          })
          .select('id')
          .single();

      if (productError) throw productError;

      const { error: mrpError } = await supabase
        .from('product_mrp_history')
        .insert({
          product_id: productData.id,
          mrp_per_bottle: Number(mrp),
          effective_from: date,
          effective_to: null
        });

      if (mrpError) throw mrpError;

      await loadDailyAudit();

      setBrand('');
      setName('');
      setCategory('Whisky');
      setBottleSize('750');
      setTyp(12);
      setMrp('');

      setSuccessMessage('Product added successfully.');

    } catch (error) {
      setDbError(error.message || 'Unable to save product.');
    } finally {
      setSaving(false);
    }
  };

  // Calculate product stock and sales.
  const calc = (p) => {
    const r = rows[p.id] || {};

    const opening =
      (Number(r.oc || 0) * p.typ) + Number(r.ol || 0);

    const inflow =
      (Number(r.ic || 0) * p.typ) + Number(r.il || 0);

    const closing =
      (Number(r.cc || 0) * p.typ) + Number(r.cl || 0);

    const sold = opening + inflow - closing;

    return {
      opening,
      inflow,
      closing,
      sold,
      sales: sold * p.mrp,
      cb: closing * (p.closingMrp || p.mrp)
    };
  };

  const activeProducts = products.filter((p) => p.active);

  const visible = activeProducts.filter((p) => {
    const x = calc(p);
    return x.opening + x.inflow + x.closing > 0;
  });

  const totals = visible.reduce(
    (a, p) => {
      const x = calc(p);
      a.opening += x.opening;
      a.inflow += x.inflow;
      a.closing += x.closing;
      a.sales += x.sales;
      a.cb += x.cb;
      a.units += x.sold;
      return a;
    },
    {
      opening: 0,
      inflow: 0,
      closing: 0,
      sales: 0,
      cb: 0,
      units: 0
    }
  );

  const update = (id, key, value) => {
    setRows((previous) => ({
      ...previous,
      [id]: {
        ...(previous[id] || {}),
        [key]: Math.max(0, Number(value) || 0)
      }
    }));
  };

  const field = (p, key, label) => (
    <input
      aria-label={label}
      type="number"
      min="0"
      step="1"
      value={(rows[p.id] || {})[key] ?? 0}
      onChange={(e) => update(p.id, key, e.target.value)}
    />
  );

  return (
    <div className="shell">

      <header>
        <div>
          <div className="eyebrow">
            INVENTORY • SALES • DAILY AUDIT
          </div>
          <h1>Liquor Mart</h1>
          <p>Daily stock register and reconciliation</p>
        </div>

        <input
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
      </header>

      <nav>
        {[
          ['audit', 'Daily audit'],
          ['products', 'Products'],
          ['reports', 'Summary']
        ].map(([value, label]) => (
          <button
            key={value}
            className={tab === value ? 'active' : ''}
            onClick={() => setTab(value)}
          >
            {label}
          </button>
        ))}
      </nav>

      {dbError && (
        <section className="panel">
          <p className="bad">{dbError}</p>
          <button onClick={loadDailyAudit}>Retry loading</button>
        </section>
      )}

      {tab === 'products' && (
        <section className="panel">
          <h2>Add product / variant</h2>

          <div className="formgrid">
            <label>
              Brand
              <input
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                placeholder="e.g. Royal Stag"
              />
            </label>

            <label>
              Product / variant
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Royal Stag 750ml"
              />
            </label>

            <label>
              Bottle size (ml)
              <input
                type="number"
                min="1"
                value={bottleSize}
                onChange={(e) => setBottleSize(e.target.value)}
              />
            </label>

            <label>
              Category
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                {[
                  'Whisky', 'Beer', 'Wine', 'Vodka',
                  'Rum', 'Gin', 'Brandy', 'Other'
                ].map((item) => (
                  <option key={item} value={item}>{item}</option>
                ))}
              </select>
            </label>

            <label>
              TYP – bottles per case
              <input
                type="number"
                min="1"
                value={typ}
                onChange={(e) => setTyp(e.target.value)}
              />
            </label>

            <label>
              MRP per bottle (₹)
              <input
                type="number"
                min="0"
                step="0.01"
                value={mrp}
                onChange={(e) => setMrp(e.target.value)}
              />
            </label>
          </div>

          <button
            className="primary"
            onClick={addProduct}
            disabled={saving}
          >
            {saving ? 'Saving...' : 'Add product'}
          </button>

          {successMessage && <p>{successMessage}</p>}

          <h3>Active products ({activeProducts.length})</h3>

          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  <th>Brand</th>
                  <th>Product</th>
                  <th>Size</th>
                  <th>Category</th>
                  <th>TYP</th>
                  <th>MRP / bottle</th>
                </tr>
              </thead>
              <tbody>
                {activeProducts.map((p) => (
                  <tr key={p.id}>
                    <td>{p.brand}</td>
                    <td>{p.name}</td>
                    <td>{p.bottleSize || '-'} ml</td>
                    <td>{p.category}</td>
                    <td>{p.typ}</td>
                    <td>{money(p.mrp)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {tab === 'audit' && (
        <>
          <div className="stats">
            <div>
              <span>Products in register</span>
              <b>{visible.length}</b>
            </div>
            <div>
              <span>Calculated sales</span>
              <b>{money(totals.sales)}</b>
            </div>
            <div>
              <span>Closing C.B at MRP</span>
              <b>{money(totals.cb)}</b>
            </div>
            <div>
              <span>Calculated outflow</span>
              <b>{totals.units} bottles</b>
            </div>
          </div>

          <section className="panel">
            <div className="sectionhead">
              <div>
                <h2>Daily stock register</h2>
                <p>Business date: {date}</p>
                <p>
                  Opening stock is loaded from the previous day's
                  closing stock.
                </p>
              </div>
              <button onClick={() => window.print()}>Print</button>
            </div>

            {loading ? (
              <p>Loading daily stock from Supabase...</p>
            ) : visible.length === 0 ? (
              <p className="empty">
                No stock records found for this date.
              </p>
            ) : (
              <div className="tablewrap">
                <table>
                  <thead>
                    <tr>
                      <th>Product</th>
                      <th>TYP</th>
                      <th>Opening<br />Cases</th>
                      <th>Opening<br />Loose</th>
                      <th>In<br />Cases</th>
                      <th>In<br />Loose</th>
                      <th>Closing<br />Cases</th>
                      <th>Closing<br />Loose</th>
                      <th>Sold</th>
                      <th>Sales value</th>
                      <th>C.B</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map((p) => {
                      const x = calc(p);

                      return (
                        <tr key={p.id}>
                          <td>
                            <b>{p.brand}</b>
                            <small>
                              {p.name} · {money(p.mrp)}/btl
                            </small>
                          </td>
                          <td>{p.typ}</td>
                          <td>{field(p, 'oc', 'Opening cases')}</td>
                          <td>{field(p, 'ol', 'Opening loose')}</td>
                          <td>{field(p, 'ic', 'Incoming cases')}</td>
                          <td>{field(p, 'il', 'Incoming loose')}</td>
                          <td>{field(p, 'cc', 'Closing cases')}</td>
                          <td>{field(p, 'cl', 'Closing loose')}</td>
                          <td className={x.sold < 0 ? 'bad' : ''}>
                            {x.sold}
                          </td>
                          <td>{money(x.sales)}</td>
                          <td>{money(x.cb)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            <div className="summary">
              <p>Opening stock <strong>{totals.opening} bottles</strong></p>
              <p>Incoming stock <strong>{totals.inflow} bottles</strong></p>
              <p>Sold bottles <strong>{totals.units} bottles</strong></p>
              <p>Closing stock <strong>{totals.closing} bottles</strong></p>
              <p>Sales value <strong>{money(totals.sales)}</strong></p>
              <p>Closing stock C.B <strong>{money(totals.cb)}</strong></p>
            </div>

            <p className="note">
              Sold bottles = opening + incoming − closing.
              Negative sales indicate a stock-entry issue.
            </p>
          </section>
        </>
      )}

      {tab === 'reports' && (
        <section className="panel">
          <h2>Daily summary – {date}</h2>

          {loading ? (
            <p>Loading summary...</p>
          ) : (
            <>
              <div className="summary">
                <p>Products <strong>{visible.length}</strong></p>
                <p>Opening stock <strong>{totals.opening} bottles</strong></p>
                <p>Incoming stock <strong>{totals.inflow} bottles</strong></p>
                <p>Sold bottles <strong>{totals.units} bottles</strong></p>
                <p>Closing stock <strong>{totals.closing} bottles</strong></p>
                <p>Calculated sales <strong>{money(totals.sales)}</strong></p>
                <p>Closing stock C.B <strong>{money(totals.cb)}</strong></p>
              </div>

              <h3>Product-wise sales</h3>
              <div className="tablewrap">
                <table>
                  <thead>
                    <tr>
                      <th>Product</th>
                      <th>Opening</th>
                      <th>Incoming</th>
                      <th>Sold</th>
                      <th>Closing</th>
                      <th>Sales value</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map((p) => {
                      const x = calc(p);
                      return (
                        <tr key={p.id}>
                          <td>{p.brand} – {p.name}</td>
                          <td>{x.opening}</td>
                          <td>{x.inflow}</td>
                          <td>{x.sold}</td>
                          <td>{x.closing}</td>
                          <td>{money(x.sales)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <button
                className="primary"
                onClick={() => window.print()}
              >
                Print daily summary
              </button>
            </>
          )}

          <p className="note">
            Payments and expenses are not yet connected to this report.
          </p>
        </section>
      )}

      <footer>
        Liquor Mart · Product master and daily stock audit connected
        to Supabase. Daily register edits are currently read-only.
      </footer>

    </div>
  );
}

createRoot(document.getElementById('root')).render(<App />);
