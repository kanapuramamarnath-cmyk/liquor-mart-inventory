
import React from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';
import { supabase } from './supabase';

const money = (n) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2
  }).format(Number(n || 0));

function getToday() {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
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
  const [date, setDate] = React.useState(getToday());
  const [products, setProducts] = React.useState([]);
  const [rows, setRows] = React.useState({});
  const [expenses, setExpenses] = React.useState([]);
  const [payments, setPayments] = React.useState({
    CASH: 0,
    UPI: 0,
    CARD: 0
  });

  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [dbError, setDbError] = React.useState('');
  const [successMessage, setSuccessMessage] = React.useState('');
  const [tab, setTab] = React.useState('audit');

  // Product master fields
  const [brand, setBrand] = React.useState('');
  const [name, setName] = React.useState('');
  const [category, setCategory] = React.useState('Whisky');
  const [bottleSize, setBottleSize] = React.useState('750');
  const [typ, setTyp] = React.useState('12');
  const [mrp, setMrp] = React.useState('');

  // Receipt form
  const [receiptProduct, setReceiptProduct] = React.useState('');
  const [receiptCases, setReceiptCases] = React.useState('0');
  const [receiptLoose, setReceiptLoose] = React.useState('0');
  const [receiptNote, setReceiptNote] = React.useState('');

  // Expense form
  const [expenseCategory, setExpenseCategory] = React.useState('Transport');
  const [expenseDescription, setExpenseDescription] = React.useState('');
  const [expenseAmount, setExpenseAmount] = React.useState('');
  const [expenseMode, setExpenseMode] = React.useState('CASH');

  const [filter, setFilter] = React.useState('movement');
  const [search, setSearch] = React.useState('');

  const loadDailyAudit = async () => {
    setLoading(true);
    setDbError('');
    setSuccessMessage('');

    try {
      const priorDate = previousDate(date);

      const [
        productResult,
        openingResult,
        receiptResult,
        closingResult,
        salesResult,
        expenseResult,
        paymentResult
      ] = await Promise.all([
        supabase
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
          .order('product_name'),

        supabase
          .from('daily_closing_stock')
          .select('product_id,closing_bottles')
          .eq('business_date', priorDate),

        supabase
          .from('stock_receipt')
          .select('id,product_id,cases,loose_bottles,reference_note')
          .eq('business_date', date),

        supabase
          .from('daily_closing_stock')
          .select('product_id,closing_bottles,mrp_snapshot')
          .eq('business_date', date),

        supabase
          .from('daily_product_sales')
          .select('product_id,sold_bottles,mrp_snapshot')
          .eq('business_date', date),

        supabase
          .from('expense')
          .select('id,category,description,amount,paid_from')
          .eq('business_date', date)
          .order('id'),

        supabase
          .from('daily_payment')
          .select('payment_mode,amount')
          .eq('business_date', date)
      ]);

      for (const result of [
        productResult,
        openingResult,
        receiptResult,
        closingResult,
        salesResult,
        expenseResult,
        paymentResult
      ]) {
        if (result.error) throw result.error;
      }

      const productList = (productResult.data || []).map((p) => {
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
          typ: Number(p.bottles_per_case),
          mrp: Number(history[0]?.mrp_per_bottle || 0),
          active: p.active
        };
      });

      const openingMap = {};
      const incomingMap = {};
      const closingMap = {};
      const salesMap = {};

      (openingResult.data || []).forEach((item) => {
        openingMap[item.product_id] = Number(item.closing_bottles || 0);
      });

      (receiptResult.data || []).forEach((item) => {
        const id = item.product_id;
        const product = productList.find((p) => p.id === id);
        if (!product) return;

        incomingMap[id] = (incomingMap[id] || 0) +
          Number(item.cases || 0) * product.typ +
          Number(item.loose_bottles || 0);
      });

      (closingResult.data || []).forEach((item) => {
        closingMap[item.product_id] = {
          bottles: Number(item.closing_bottles || 0),
          mrp: Number(item.mrp_snapshot || 0)
        };
      });

      (salesResult.data || []).forEach((item) => {
        salesMap[item.product_id] = {
          bottles: Number(item.sold_bottles || 0),
          mrp: Number(item.mrp_snapshot || 0)
        };
      });

      const loadedRows = {};

      productList.forEach((p) => {
        const opening = openingMap[p.id] || 0;
        const incoming = incomingMap[p.id] || 0;
        const closing = closingMap[p.id]?.bottles || 0;
        const manualSold = salesMap[p.id]?.bottles || 0;

        const o = bottlesToCasesAndLoose(opening, p.typ);
        const i = bottlesToCasesAndLoose(incoming, p.typ);
        const c = bottlesToCasesAndLoose(closing, p.typ);

        loadedRows[p.id] = {
          oc: o.cases,
          ol: o.loose,
          incoming,
          ic: i.cases,
          il: i.loose,
          cc: c.cases,
          cl: c.loose,
          manualSold
        };

        p.closingMrp = closingMap[p.id]?.mrp || p.mrp;
        p.salesMrp = salesMap[p.id]?.mrp || p.mrp;
      });

      const paymentMap = { CASH: 0, UPI: 0, CARD: 0 };
      (paymentResult.data || []).forEach((item) => {
        paymentMap[item.payment_mode] = Number(item.amount || 0);
      });

      setProducts(productList);
      setRows(loadedRows);
      setExpenses(expenseResult.data || []);
      setPayments(paymentMap);
    } catch (error) {
      setDbError(error.message || 'Unable to load daily audit.');
    } finally {
      setLoading(false);
    }
  };

  React.useEffect(() => {
    loadDailyAudit();
  }, [date]);

  const updateRow = (id, key, value) => {
    setRows((previous) => ({
      ...previous,
      [id]: {
        ...(previous[id] || {}),
        [key]: Math.max(0, Number(value) || 0)
      }
    }));
  };

  const updatePayment = (mode, value) => {
    setPayments((previous) => ({
      ...previous,
      [mode]: Math.max(0, Number(value) || 0)
    }));
  };

  const calc = (p) => {
    const r = rows[p.id] || {};

    const opening = Number(r.oc || 0) * p.typ + Number(r.ol || 0);
    const incoming = Number(r.incoming || 0);
    const closing = Number(r.cc || 0) * p.typ + Number(r.cl || 0);

    const stockSold = opening + incoming - closing;
    const manualSold = Number(r.manualSold || 0);
    const difference = manualSold - stockSold;

    return {
      opening,
      incoming,
      closing,
      stockSold,
      manualSold,
      difference,
      sales: manualSold * (p.salesMrp || p.mrp),
      stockSales: stockSold * p.mrp,
      cb: closing * (p.closingMrp || p.mrp)
    };
  };

  const activeProducts = products.filter((p) => p.active);

  const movementProducts = activeProducts.filter((p) => {
    const x = calc(p);
    return x.opening > 0 ||
      x.incoming > 0 ||
      x.closing > 0 ||
      x.manualSold > 0;
  });

  const filteredProducts = activeProducts.filter((p) => {
    const x = calc(p);
    const matchesSearch =
      `${p.brand} ${p.name} ${p.category}`.toLowerCase()
        .includes(search.toLowerCase());

    if (!matchesSearch) return false;
    if (filter === 'all') return true;
    if (filter === 'sold') return x.manualSold > 0;
    if (filter === 'remaining') return x.closing > 0;
    if (filter === 'difference') return x.difference !== 0;
    return x.opening > 0 || x.incoming > 0 ||
      x.closing > 0 || x.manualSold > 0;
  });

  const totals = movementProducts.reduce((a, p) => {
    const x = calc(p);
    a.opening += x.opening;
    a.incoming += x.incoming;
    a.closing += x.closing;
    a.stockSold += x.stockSold;
    a.manualSold += x.manualSold;
    a.difference += x.difference;
    a.sales += x.sales;
    a.stockSales += x.stockSales;
    a.cb += x.cb;
    return a;
  }, {
    opening: 0,
    incoming: 0,
    closing: 0,
    stockSold: 0,
    manualSold: 0,
    difference: 0,
    sales: 0,
    stockSales: 0,
    cb: 0
  });

  const expenseTotal = expenses.reduce(
    (sum, item) => sum + Number(item.amount || 0), 0
  );

  const paymentTotal =
    Number(payments.CASH || 0) +
    Number(payments.UPI || 0) +
    Number(payments.CARD || 0);

  const netCollections = paymentTotal - expenseTotal;
  const collectionDifference = paymentTotal - totals.sales;

  const field = (p, key, label) => (
    <input
      aria-label={label}
      type="number"
      min="0"
      step="1"
      value={(rows[p.id] || {})[key] ?? 0}
      onChange={(e) => updateRow(p.id, key, e.target.value)}
    />
  );

  const ensureBusinessDay = async () => {
    const { error } = await supabase
      .from('business_day')
      .upsert(
        { business_date: date, status: 'OPEN' },
        { onConflict: 'business_date', ignoreDuplicates: true }
      );

    if (error) throw error;
  };

  // Save manually entered sales and physical closing stock.
  const saveDailyAudit = async () => {
    setSaving(true);
    setDbError('');
    setSuccessMessage('');

    try {
      await ensureBusinessDay();

      const stockRows = [];
      const salesRows = [];

      movementProducts.forEach((p) => {
        const x = calc(p);

        if (x.closing < 0) {
          throw new Error(`${p.name}: closing stock cannot be negative.`);
        }

        stockRows.push({
          business_date: date,
          product_id: p.id,
          closing_bottles: x.closing,
          mrp_snapshot: p.mrp
        });

        salesRows.push({
          business_date: date,
          product_id: p.id,
          sold_bottles: x.manualSold,
          mrp_snapshot: p.mrp
        });
      });

      if (stockRows.length) {
        const { error } = await supabase
          .from('daily_closing_stock')
          .upsert(stockRows, { onConflict: 'business_date,product_id' });

        if (error) throw error;
      }

      if (salesRows.length) {
        const { error } = await supabase
          .from('daily_product_sales')
          .upsert(salesRows, { onConflict: 'business_date,product_id' });

        if (error) throw error;
      }

      setSuccessMessage('Daily sales and closing stock saved successfully.');
      await loadDailyAudit();
    } catch (error) {
      setDbError(error.message || 'Unable to save daily audit.');
    } finally {
      setSaving(false);
    }
  };

  // Add a new incoming stock receipt.
  const addReceipt = async () => {
    setDbError('');
    setSuccessMessage('');

    const product = products.find(
      (p) => String(p.id) === String(receiptProduct)
    );

    const cases = Number(receiptCases || 0);
    const loose = Number(receiptLoose || 0);

    if (!product) {
      setDbError('Please select a product for the receipt.');
      return;
    }

    if (
      !Number.isInteger(cases) || cases < 0 ||
      !Number.isInteger(loose) || loose < 0 ||
      (cases === 0 && loose === 0)
    ) {
      setDbError('Enter a valid case or loose bottle quantity.');
      return;
    }

    setSaving(true);

    try {
      await ensureBusinessDay();

      const { error } = await supabase
        .from('stock_receipt')
        .insert({
          business_date: date,
          product_id: product.id,
          cases,
          loose_bottles: loose,
          reference_note: receiptNote.trim() || null
        });

      if (error) throw error;

      setReceiptCases('0');
      setReceiptLoose('0');
      setReceiptNote('');
      setReceiptProduct('');

      await loadDailyAudit();
      setSuccessMessage('Incoming stock receipt saved.');
    } catch (error) {
      setDbError(error.message || 'Unable to save receipt.');
    } finally {
      setSaving(false);
    }
  };

  // Save daily cash, UPI and card collections.
  const savePayments = async () => {
    setSaving(true);
    setDbError('');
    setSuccessMessage('');

    try {
      await ensureBusinessDay();

      const paymentRows = ['CASH', 'UPI', 'CARD'].map((mode) => ({
        business_date: date,
        payment_mode: mode,
        amount: Number(payments[mode] || 0)
      }));

      const { error } = await supabase
        .from('daily_payment')
        .upsert(paymentRows, {
          onConflict: 'business_date,payment_mode'
        });

      if (error) throw error;

      setSuccessMessage('Daily payment collections saved.');
      await loadDailyAudit();
    } catch (error) {
      setDbError(error.message || 'Unable to save payments.');
    } finally {
      setSaving(false);
    }
  };

  // Add an expense record.
  const addExpense = async () => {
    const amount = Number(expenseAmount);

    if (!Number.isFinite(amount) || amount <= 0) {
      setDbError('Enter a valid expense amount.');
      return;
    }

    setSaving(true);
    setDbError('');
    setSuccessMessage('');

    try {
      await ensureBusinessDay();

      const { error } = await supabase
        .from('expense')
        .insert({
          business_date: date,
          category: expenseCategory,
          description: expenseDescription.trim() || null,
          amount,
          paid_from: expenseMode
        });

      if (error) throw error;

      setExpenseAmount('');
      setExpenseDescription('');

      await loadDailyAudit();
      setSuccessMessage('Expense saved successfully.');
    } catch (error) {
      setDbError(error.message || 'Unable to save expense.');
    } finally {
      setSaving(false);
    }
  };

  // Add product to the existing product master.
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
      const { data: brandData, error: brandError } = await supabase
        .from('brand')
        .upsert(
          { name: brand.trim(), active: true },
          { onConflict: 'name' }
        )
        .select('id')
        .single();

      if (brandError) throw brandError;

      const { data: productData, error: productError } = await supabase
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
      setTyp('12');
      setMrp('');
      setSuccessMessage('Product added successfully.');
    } catch (error) {
      setDbError(error.message || 'Unable to save product.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="shell">
      <header>
        <div>
          <div className="eyebrow">INVENTORY • SALES • DAILY AUDIT</div>
          <h1>Liquor Mart</h1>
          <p>Daily stock register and sales reconciliation</p>
        </div>

        <label>
          Business date
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </label>
      </header>

      <nav>
        {[
          ['audit', 'Daily audit'],
          ['products', 'Products'],
          ['expenses', 'Expenses'],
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

      {successMessage && (
        <section className="panel">
          <p className="good">{successMessage}</p>
        </section>
      )}

      {loading ? (
        <section className="panel">
          <p>Loading records from Supabase...</p>
        </section>
      ) : (
        <>
          {tab === 'audit' && (
            <>
              <div className="stats">
                <div>
                  <span>Manual sales</span>
                  <b>{money(totals.sales)}</b>
                </div>
                <div>
                  <span>Stock-based sales</span>
                  <b>{totals.stockSold} bottles</b>
                </div>
                <div>
                  <span>Sales difference</span>
                  <b className={totals.difference !== 0 ? 'bad' : ''}>
                    {totals.difference} bottles
                  </b>
                </div>
                <div>
                  <span>Closing stock C.B</span>
                  <b>{money(totals.cb)}</b>
                </div>
              </div>

              <section className="panel">
                <div className="sectionhead">
                  <div>
                    <h2>Daily product audit</h2>
                    <p>Business date: {date}</p>
                    <p>
                      Manual sales are compared with stock-based sales.
                      Enter the physical closing stock and manual sold
                      quantities, then save.
                    </p>
                  </div>
                  <button onClick={() => window.print()}>Print</button>
                </div>

                <div className="formgrid">
                  <label>
                    Search product
                    <input
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Brand or product name"
                    />
                  </label>

                  <label>
                    Show products
                    <select
                      value={filter}
                      onChange={(e) => setFilter(e.target.value)}
                    >
                      <option value="movement">Products with movement</option>
                      <option value="all">All active products</option>
                      <option value="sold">Products with manual sales</option>
                      <option value="remaining">Products with closing stock</option>
                      <option value="difference">Discrepancies only</option>
                    </select>
                  </label>
                </div>

                <div className="tablewrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Product</th>
                        <th>TYP</th>
                        <th>Opening</th>
                        <th>Received</th>
                        <th>Manual sold</th>
                        <th>Stock sold</th>
                        <th>Difference</th>
                        <th>Closing cases</th>
                        <th>Closing loose</th>
                        <th>Sales value</th>
                        <th>C.B</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredProducts.map((p) => {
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
                            <td>{x.opening}</td>
                            <td>{x.incoming}</td>
                            <td>
                              <input
                                type="number"
                                min="0"
                                step="1"
                                value={(rows[p.id] || {}).manualSold ?? 0}
                                onChange={(e) =>
                                  updateRow(p.id, 'manualSold', e.target.value)
                                }
                              />
                            </td>
                            <td className={x.stockSold < 0 ? 'bad' : ''}>
                              {x.stockSold}
                            </td>
                            <td className={x.difference !== 0 ? 'bad' : 'good'}>
                              {x.difference > 0 ? '+' : ''}{x.difference}
                            </td>
                            <td>{field(p, 'cc', 'Closing cases')}</td>
                            <td>{field(p, 'cl', 'Closing loose bottles')}</td>
                            <td>{money(x.sales)}</td>
                            <td>{money(x.cb)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="summary">
                  <p>Opening stock <strong>{totals.opening} bottles</strong></p>
                  <p>Incoming stock <strong>{totals.incoming} bottles</strong></p>
                  <p>Manual sold <strong>{totals.manualSold} bottles</strong></p>
                  <p>Stock-based sold <strong>{totals.stockSold} bottles</strong></p>
                  <p>Difference <strong>{totals.difference} bottles</strong></p>
                  <p>Closing stock <strong>{totals.closing} bottles</strong></p>
                  <p>Manual sales value <strong>{money(totals.sales)}</strong></p>
                  <p>Closing stock C.B <strong>{money(totals.cb)}</strong></p>
                </div>

                <p className="note">
                  Stock-based sold = opening + received − closing.
                  Difference = manual sold − stock-based sold.
                  A non-zero difference needs investigation.
                </p>

                <button
                  className="primary"
                  onClick={saveDailyAudit}
                  disabled={saving}
                >
                  {saving ? 'Saving...' : 'Save sales and closing stock'}
                </button>
              </section>

              <section className="panel">
                <h2>Record incoming stock</h2>
                <p>
                  Each receipt is saved as a separate entry. Cases are
                  converted using the selected product's TYP.
                </p>

                <div className="formgrid">
                  <label>
                    Product
                    <select
                      value={receiptProduct}
                      onChange={(e) => setReceiptProduct(e.target.value)}
                    >
                      <option value="">Select product</option>
                      {activeProducts.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.brand} – {p.name} (TYP {p.typ})
                        </option>
                      ))}
                    </select>
                  </label>

                  <label>
                    Cases received
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={receiptCases}
                      onChange={(e) => setReceiptCases(e.target.value)}
                    />
                  </label>

                  <label>
                    Loose bottles
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={receiptLoose}
                      onChange={(e) => setReceiptLoose(e.target.value)}
                    />
                  </label>

                  <label>
                    Reference / note
                    <input
                      value={receiptNote}
                      onChange={(e) => setReceiptNote(e.target.value)}
                      placeholder="Invoice or supplier reference"
                    />
                  </label>
                </div>

                <button
                  className="primary"
                  onClick={addReceipt}
                  disabled={saving}
                >
                  {saving ? 'Saving...' : 'Add incoming receipt'}
                </button>
              </section>
            </>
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

          {tab === 'expenses' && (
            <>
              <div className="stats">
                <div>
                  <span>Total expenses</span>
                  <b>{money(expenseTotal)}</b>
                </div>
                <div>
                  <span>Cash expenses</span>
                  <b>
                    {money(expenses
                      .filter((e) => e.paid_from === 'CASH')
                      .reduce((s, e) => s + Number(e.amount), 0))}
                  </b>
                </div>
                <div>
                  <span>UPI expenses</span>
                  <b>
                    {money(expenses
                      .filter((e) => e.paid_from === 'UPI')
                      .reduce((s, e) => s + Number(e.amount), 0))}
                  </b>
                </div>
                <div>
                  <span>Card expenses</span>
                  <b>
                    {money(expenses
                      .filter((e) => e.paid_from === 'CARD')
                      .reduce((s, e) => s + Number(e.amount), 0))}
                  </b>
                </div>
              </div>

              <section className="panel">
                <h2>Add daily expense</h2>

                <div className="formgrid">
                  <label>
                    Expense category
                    <select
                      value={expenseCategory}
                      onChange={(e) => setExpenseCategory(e.target.value)}
                    >
                      {[
                        'Transport', 'Salary', 'Electricity', 'Rent',
                        'Maintenance', 'Food', 'Other'
                      ].map((item) => (
                        <option key={item} value={item}>{item}</option>
                      ))}
                    </select>
                  </label>

                  <label>
                    Description
                    <input
                      value={expenseDescription}
                      onChange={(e) => setExpenseDescription(e.target.value)}
                      placeholder="Expense details"
                    />
                  </label>

                  <label>
                    Amount (₹)
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={expenseAmount}
                      onChange={(e) => setExpenseAmount(e.target.value)}
                    />
                  </label>

                  <label>
                    Paid from
                    <select
                      value={expenseMode}
                      onChange={(e) => setExpenseMode(e.target.value)}
                    >
                      <option value="CASH">Cash</option>
                      <option value="UPI">UPI</option>
                      <option value="CARD">Card</option>
                    </select>
                  </label>
                </div>

                <button
                  className="primary"
                  onClick={addExpense}
                  disabled={saving}
                >
                  {saving ? 'Saving...' : 'Add expense'}
                </button>

                <h3>Expenses for {date}</h3>
                <div className="tablewrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Category</th>
                        <th>Description</th>
                        <th>Paid from</th>
                        <th>Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {expenses.map((e) => (
                        <tr key={e.id}>
                          <td>{e.category}</td>
                          <td>{e.description || '-'}</td>
                          <td>{e.paid_from}</td>
                          <td>{money(e.amount)}</td>
                        </tr>
                      ))}
                      {expenses.length === 0 && (
                        <tr><td colSpan="4">No expenses recorded.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}

          {tab === 'reports' && (
            <>
              <div className="stats">
                <div>
                  <span>Manual sales</span>
                  <b>{money(totals.sales)}</b>
                </div>
                <div>
                  <span>Total collections</span>
                  <b>{money(paymentTotal)}</b>
                </div>
                <div>
                  <span>Total expenses</span>
                  <b>{money(expenseTotal)}</b>
                </div>
                <div>
                  <span>Net collections</span>
                  <b>{money(netCollections)}</b>
                </div>
              </div>

              <section className="panel">
                <div className="sectionhead">
                  <div>
                    <h2>Daily financial summary – {date}</h2>
                    <p>Product sales, payment and expense reconciliation</p>
                  </div>
                  <button onClick={() => window.print()}>Print report</button>
                </div>

                <div className="summary">
                  <p>Opening stock <strong>{totals.opening} bottles</strong></p>
                  <p>Incoming stock <strong>{totals.incoming} bottles</strong></p>
                  <p>Manual sold <strong>{totals.manualSold} bottles</strong></p>
                  <p>Stock-based sold <strong>{totals.stockSold} bottles</strong></p>
                  <p>Sales difference <strong>{totals.difference} bottles</strong></p>
                  <p>Manual sales value <strong>{money(totals.sales)}</strong></p>
                  <p>Stock-based sales value <strong>{money(totals.stockSales)}</strong></p>
                  <p>Closing stock <strong>{totals.closing} bottles</strong></p>
                  <p>Closing stock C.B <strong>{money(totals.cb)}</strong></p>
                  <p>Total expenses <strong>{money(expenseTotal)}</strong></p>
                  <p>Total collections <strong>{money(paymentTotal)}</strong></p>
                  <p>Net collections after expenses <strong>{money(netCollections)}</strong></p>
                  <p>
                    Collections less manual sales
                    <strong className={Math.abs(collectionDifference) > 0.01 ? 'bad' : 'good'}>
                      {money(collectionDifference)}
                    </strong>
                  </p>
                </div>

                <h3>Payment reconciliation</h3>
                <div className="formgrid">
                  {['CASH', 'UPI', 'CARD'].map((mode) => (
                    <label key={mode}>
                      {mode} collection (₹)
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={payments[mode]}
                        onChange={(e) => updatePayment(mode, e.target.value)}
                      />
                    </label>
                  ))}
                </div>

                <button
                  className="primary"
                  onClick={savePayments}
                  disabled={saving}
                >
                  {saving ? 'Saving...' : 'Save payment collections'}
                </button>

                <h3>Product-wise sales and stock reconciliation</h3>
                <div className="tablewrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Product</th>
                        <th>Opening</th>
                        <th>Received</th>
                        <th>Manual sold</th>
                        <th>Stock sold</th>
                        <th>Difference</th>
                        <th>Closing</th>
                        <th>Sales value</th>
                      </tr>
                    </thead>
                    <tbody>
                      {movementProducts.map((p) => {
                        const x = calc(p);
                        return (
                          <tr key={p.id}>
                            <td>{p.brand} – {p.name}</td>
                            <td>{x.opening}</td>
                            <td>{x.incoming}</td>
                            <td>{x.manualSold}</td>
                            <td>{x.stockSold}</td>
                            <td className={x.difference !== 0 ? 'bad' : 'good'}>
                              {x.difference}
                            </td>
                            <td>{x.closing}</td>
                            <td>{money(x.sales)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <h3>Daily expense details</h3>
                <div className="tablewrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Category</th>
                        <th>Description</th>
                        <th>Payment mode</th>
                        <th>Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {expenses.map((e) => (
                        <tr key={e.id}>
                          <td>{e.category}</td>
                          <td>{e.description || '-'}</td>
                          <td>{e.paid_from}</td>
                          <td>{money(e.amount)}</td>
                        </tr>
                      ))}
                      {expenses.length === 0 && (
                        <tr><td colSpan="4">No expenses recorded.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}
        </>
      )}

      <footer>
        Liquor Mart · Supabase connected · Manual sales and stock-based
        reconciliation · Daily expenses and payment records
      </footer>
    </div>
  );
}

createRoot(document.getElementById('root')).render(<App />);
