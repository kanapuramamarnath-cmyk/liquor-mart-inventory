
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

function App() {
  const [date, setDate] = React.useState(getToday());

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

  // Load products from Supabase
  const loadProducts = async () => {
    setLoading(true);
    setDbError('');

    try {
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
        const history = [...(p.product_mrp_history || [])]
          .sort((a, b) =>
            b.effective_from.localeCompare(a.effective_from)
          );

        const currentMrp =
          history.find((x) => x.effective_to === null) ||
          history[0];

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
          mrp: Number(currentMrp?.mrp_per_bottle || 0),
          active: p.active
        };
      });

      setProducts(mapped);
    } catch (error) {
      setDbError(error.message || 'Unable to load products.');
    } finally {
      setLoading(false);
    }
  };

  React.useEffect(() => {
    loadProducts();
  }, []);

  // Add product to Supabase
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
      // Find or create brand
      const { data: brandData, error: brandError } =
        await supabase
          .from('brand')
          .upsert(
            {
              name: brand.trim(),
              active: true
            },
            {
              onConflict: 'name'
            }
          )
          .select('id')
          .single();

      if (brandError) throw brandError;

      // Create product variant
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

      // Save initial MRP history
      const { error: mrpError } = await supabase
        .from('product_mrp_history')
        .insert({
          product_id: productData.id,
          mrp_per_bottle: Number(mrp),
          effective_from: date,
          effective_to: null
        });

      if (mrpError) throw mrpError;

      await loadProducts();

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

  // Update daily stock fields
  const update = (id, key, value) => {
    setRows((previous) => ({
      ...previous,
      [id]: {
        ...(previous[id] || {}),
        [key]: Math.max(0, Number(value) || 0)
      }
    }));
  };

  // Calculate stock and sales
  const calc = (p) => {
    const r = rows[p.id] || {};

    const opening =
      (r.oc || 0) * p.typ + (r.ol || 0);

    const inflow =
      (r.ic || 0) * p.typ + (r.il || 0);

    const closing =
      (r.cc || 0) * p.typ + (r.cl || 0);

    const sold = opening + inflow - closing;

    return {
      opening,
      inflow,
      closing,
      sold,
      sales: sold * p.mrp,
      cb: closing * p.mrp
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
      a.sales += x.sales;
      a.cb += x.cb;
      a.units += x.sold;
      return a;
    },
    {
      sales: 0,
      cb: 0,
      units: 0
    }
  );

  const field = (p, key, label) => (
    <input
      aria-label={label}
      type="number"
      min="0"
      step="1"
      value={(rows[p.id] || {})[key] ?? ''}
      onChange={(e) => update(p.id, key, e.target.value)}
      placeholder="0"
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

      {/* PRODUCTS TAB */}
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
                placeholder="e.g. Royal Stag"
              />
            </label>

            <label>
              Bottle size (ml)
              <input
                type="number"
                min="1"
                value={bottleSize}
                onChange={(e) => setBottleSize(e.target.value)}
                placeholder="750"
              />
            </label>

            <label>
              Category
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                {[
                  'Whisky',
                  'Beer',
                  'Wine',
                  'Vodka',
                  'Rum',
                  'Gin',
                  'Brandy',
                  'Other'
                ].map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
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
                placeholder="0.00"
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

          {dbError && (
            <p className="bad">{dbError}</p>
          )}

          {successMessage && (
            <p>{successMessage}</p>
          )}

          <h3>Active products ({activeProducts.length})</h3>

          {loading ? (
            <p>Loading products from Supabase...</p>
          ) : (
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
                      <td>{p.bottleSize || '-' } ml</td>
                      <td>{p.category}</td>
                      <td>{p.typ}</td>
                      <td>{money(p.mrp)}</td>
                    </tr>
                  ))}

                  {activeProducts.length === 0 && (
                    <tr>
                      <td colSpan="6">
                        No products found. Add your first product.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

        </section>
      )}

      {/* DAILY AUDIT TAB */}
      {tab === 'audit' && (
        <>
          <div className="stats">

            <div>
              <span>Products in today's register</span>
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
                <p>
                  Enter cases and loose bottles. Products with no
                  stock or movement stay hidden.
                </p>
              </div>

              <button onClick={() => window.print()}>
                Print
              </button>
            </div>

            {loading ? (
              <p>Loading products from Supabase...</p>
            ) : dbError ? (
              <p className="bad">{dbError}</p>
            ) : visible.length === 0 ? (
              <p className="empty">
                No products have stock or movement yet.
                Add products, then enter opening stock or receipts.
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

            <p className="note">
              Calculation: sold bottles = opening + incoming − closing.
              Negative sales indicate a stock-entry issue and must be
              corrected before closing the day.
            </p>

          </section>
        </>
      )}

      {/* SUMMARY TAB */}
      {tab === 'reports' && (
        <section className="panel">

          <h2>Daily summary – {date}</h2>

          <div className="summary">
            <p>
              Calculated sales
              <strong>{money(totals.sales)}</strong>
            </p>

            <p>
              Closing stock C.B
              <strong>{money(totals.cb)}</strong>
            </p>

            <p>
              Calculated outflow
              <strong>{totals.units} bottles</strong>
            </p>
          </div>

          <p className="note">
            This is currently a daily calculation preview.
            Date-range, monthly, all-date PDF/Excel reports and
            persisted daily stock records are not yet implemented.
          </p>

          <button
            className="primary"
            onClick={() => window.print()}
          >
            Print summary
          </button>

        </section>
      )}

      <footer>
        Liquor Mart · Product master connected to Supabase.
        Daily stock entries are not yet saved to the database.
      </footer>

    </div>
  );
}

createRoot(document.getElementById('root')).render(<App />);
