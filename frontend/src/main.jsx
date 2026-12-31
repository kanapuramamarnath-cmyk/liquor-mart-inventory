import React from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';
import { supabase } from './supabase';

const money = n => new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2}).format(n || 0);
function App(){
  const [date,setDate]=React.useState(new Date().toISOString().slice(0,10));
  const [products,setProducts]=React.useState(()=>JSON.parse(localStorage.getItem('lm-products')||'[]'));
  const [brand,setBrand]=React.useState(''); const [name,setName]=React.useState('');
  const [category,setCategory]=React.useState('Whisky'); const [typ,setTyp]=React.useState(12);
  const [mrp,setMrp]=React.useState(''); const [rows,setRows]=React.useState({});
  const [tab,setTab]=React.useState('audit');
  React.useEffect(()=>localStorage.setItem('lm-products',JSON.stringify(products)),[products]);
  const addProduct=()=>{
    if(!brand.trim()||!name.trim()||Number(typ)<=0||Number(mrp)<0||mrp==='') return;
    setProducts(p=>[...p,{id:crypto.randomUUID(),brand,name,category,typ:Number(typ),mrp:Number(mrp),active:true}]);
    setBrand('');setName('');setMrp('');
  };
  const update=(id,k,v)=>setRows(r=>({...r,[id]:{...(r[id]||{}),[k]:Math.max(0,Number(v)||0)}}));
  const calc=p=>{
    const r=rows[p.id]||{};
    const opening=(r.oc||0)*p.typ+(r.ol||0), inflow=(r.ic||0)*p.typ+(r.il||0), closing=(r.cc||0)*p.typ+(r.cl||0);
    const sold=opening+inflow-closing;
    return {opening,inflow,closing,sold,sales:sold*p.mrp,cb:closing*p.mrp};
  };
  const activeProducts=products.filter(p=>p.active);
  const visible=activeProducts.filter(p=>{const x=calc(p);return x.opening+x.inflow+x.closing>0;});
  const totals=visible.reduce((a,p)=>{const x=calc(p);a.sales+=x.sales;a.cb+=x.cb;a.units+=x.sold;return a;},{sales:0,cb:0,units:0});
  const field=(p,k,label)=><input aria-label={label} type="number" min="0" value={(rows[p.id]||{})[k]??''} onChange={e=>update(p.id,k,e.target.value)} placeholder="0"/>;
  return <div className="shell">
    <header><div><div className="eyebrow">INVENTORY • SALES • DAILY AUDIT</div><h1>Liquor Mart</h1><p>Daily stock register and reconciliation</p></div><input type="date" value={date} onChange={e=>setDate(e.target.value)}/></header>
    <nav>{[['audit','Daily audit'],['products','Products'],['reports','Summary']].map(([v,l])=><button className={tab===v?'active':''} onClick={()=>setTab(v)}>{l}</button>)}</nav>
    {tab==='products'&&<section className="panel"><h2>Add product / variant</h2><div className="formgrid">
      <label>Brand<input value={brand} onChange={e=>setBrand(e.target.value)} placeholder="e.g. Example"/></label>
      <label>Product / size<input value={name} onChange={e=>setName(e.target.value)} placeholder="e.g. Example 750 ml"/></label>
      <label>Category<select value={category} onChange={e=>setCategory(e.target.value)}>{['Whisky','Beer','Wine','Vodka','Rum','Gin','Brandy','Other'].map(x=><option>{x}</option>)}</select></label>
      <label>TYP – bottles per case<input type="number" min="1" value={typ} onChange={e=>setTyp(e.target.value)}/></label>
      <label>MRP per bottle (₹)<input type="number" min="0" step="0.01" value={mrp} onChange={e=>setMrp(e.target.value)} placeholder="0.00"/></label>
    </div><button className="primary" onClick={addProduct}>Add product</button><h3>Active products ({activeProducts.length})</h3>
    <div className="tablewrap"><table><thead><tr><th>Brand</th><th>Product</th><th>Category</th><th>TYP</th><th>MRP / bottle</th></tr></thead><tbody>{activeProducts.map(p=><tr><td>{p.brand}</td><td>{p.name}</td><td>{p.category}</td><td>{p.typ}</td><td>{money(p.mrp)}</td></tr>)}</tbody></table></div></section>}
    {tab==='audit'&&<><div className="stats"><div><span>Products in today's register</span><b>{visible.length}</b></div><div><span>Calculated sales</span><b>{money(totals.sales)}</b></div><div><span>Closing C.B at MRP</span><b>{money(totals.cb)}</b></div><div><span>Calculated outflow</span><b>{totals.units} bottles</b></div></div>
      <section className="panel"><div className="sectionhead"><div><h2>Daily stock register</h2><p>Enter cases and loose bottles. Products with no stock or movement stay hidden.</p></div><button onClick={()=>window.print()}>Print</button></div>
      {visible.length===0?<p className="empty">No products have stock or movement yet. Add products, then enter opening stock or receipts.</p>:
      <div className="tablewrap"><table><thead><tr><th>Product</th><th>TYP</th><th>Opening<br/>Cases</th><th>Opening<br/>Loose</th><th>In<br/>Cases</th><th>In<br/>Loose</th><th>Closing<br/>Cases</th><th>Closing<br/>Loose</th><th>Sold</th><th>Sales value</th><th>C.B</th></tr></thead><tbody>{visible.map(p=>{const x=calc(p);return <tr><td><b>{p.brand}</b><small>{p.name} · {money(p.mrp)}/btl</small></td><td>{p.typ}</td><td>{field(p,'oc','Opening cases')}</td><td>{field(p,'ol','Opening loose')}</td><td>{field(p,'ic','In cases')}</td><td>{field(p,'il','In loose')}</td><td>{field(p,'cc','Closing cases')}</td><td>{field(p,'cl','Closing loose')}</td><td className={x.sold<0?'bad':''}>{x.sold}</td><td>{money(x.sales)}</td><td>{money(x.cb)}</td></tr>})}</tbody></table></div>}
      <p className="note">Calculation: sold bottles = opening + inflow − closing. Negative sales indicate a stock-entry issue and must be corrected before closing the day.</p></section></>}
    {tab==='reports'&&<section className="panel"><h2>Daily summary – {date}</h2><div className="summary"><p>Calculated sales <strong>{money(totals.sales)}</strong></p><p>Closing stock C.B <strong>{money(totals.cb)}</strong></p><p>Calculated outflow <strong>{totals.units} bottles</strong></p></div><p className="note">This starter preview currently prints the visible daily register. Date-range, monthly, all-date PDF/Excel reports and persisted daily records are part of the next backend implementation stage.</p><button className="primary" onClick={()=>window.print()}>Print summary</button></section>}
    <footer>Development starter · Data entered here is stored only in this browser until connected to the backend.</footer>
  </div>
}
createRoot(document.getElementById('root')).render(<App/>);
