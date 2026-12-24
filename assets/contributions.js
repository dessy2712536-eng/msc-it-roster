/* Class contributions: pieces shared by the admin tab and the student view.
   Every total comes from the back end (contrib_ in backend/Code.gs); this file only formats and exports it. */
(function(){
  const {esc, fmtDate, today} = window.Portal;
  const ghs = n => "GHS " + Number(n||0).toLocaleString("en-GB",{minimumFractionDigits:2,maximumFractionDigits:2});
  const pill = s => ({Paid:"present",Partial:"excused",Unpaid:"absent"})[s] || "none";
  const pct = c => `${Number(c.pct).toLocaleString("en-GB",{maximumFractionDigits:1})}%`;
  const STATUSES = ["Paid","Partial","Unpaid"];
  const count = (c,s) => c.rows.filter(r=>r.status===s).length;
  /* The two lists that can be printed on their own. Someone who paid part is on both: on the paid list with only
     the amount they sent, and on the other with their balance. */
  const paidRows = c => byName(c.rows.filter(r=>r.paid>0));
  const owingRows = c => byName(c.rows.filter(r=>r.status!=="Paid"));
  /* "2026-12-22" → "22 Dec 2026" */
  const day = iso => iso ? fmtDate(iso,true).replace(/^\w+, /,"") : "";

  /* Four KPI tiles and the progress bar */
  function summary(c){
    const surplus = c.balance<0, done = c.balance<=0;
    return `
    <div class="kpis">
      <div class="kpi"><div class="k">Target cost</div><div class="v">${ghs(c.target)}</div><div class="s">${esc(c.title)}</div></div>
      <div class="kpi"><div class="k">Total collected</div><div class="v" style="color:var(--present)">${ghs(c.collected)}</div><div class="s">${pct(c)} of target</div></div>
      <div class="kpi"><div class="k">${surplus?"Surplus / buffer":"Balance left"}</div><div class="v" style="color:var(${done?"--present":"--excused"})">${ghs(Math.abs(c.balance))}</div><div class="s">${surplus?"Above the target":done?"Target reached":"Still to collect"}</div></div>
      <div class="kpi"><div class="k">Per-student share</div><div class="v">${ghs(c.share)}</div><div class="s">${c.rounded?"Set by the class rep":`Split between ${c.students} students`}</div></div>
    </div>
    <div class="progress">
      <div class="top"><span><b>${pct(c)}</b> collected</span><span>${ghs(c.collected)} of ${ghs(c.target).slice(4)}</span></div>
      <div class="meter ${done?"full":""}" role="progressbar" aria-label="Collected toward the target" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.min(100,c.pct)}"><i style="width:${Math.min(100,c.pct)}%"></i></div>
    </div>`;
  }

  /* Where to send the money. It comes from the Levies tab after sign-in, so it is never in this public code. */
  function howToPay(c){
    if(!c.payTo&&!c.payId&&!c.payPhone) return "";
    return `<h2 class="section-h">How to pay</h2>
    <div class="group">
      <div class="row"><span class="grow">Amount</span><span class="val">${ghs(c.share)}</span></div>
      ${c.payNet?`<div class="row"><span class="grow">Pay with</span><span class="val" style="color:var(--label)">${esc(c.payNet)}</span></div>`:""}
      ${c.payTo?`<div class="row"><span class="grow">Merchant name</span><span class="val" style="color:var(--label);overflow-wrap:anywhere">${esc(c.payTo)}</span></div>`:""}
      ${c.payId?`<div class="row"><span class="grow">Merchant ID</span><span class="val mono" style="color:var(--label);font-weight:600">${esc(c.payId)}</span></div>`:""}
      ${c.payPhone?`<div class="row"><span class="grow">Mobile number</span><span class="val mono" style="color:var(--label);font-weight:600">${esc(c.payPhone)}</span></div>`:""}
    </div>
    <p class="section-f">Check that the merchant name matches before you confirm the payment.</p>`;
  }

  /* Excel statement for sharing with the class: no index numbers or notes (see classContrib_ in Code.gs) */
  function excel(c, me){
    const live=c.payments.filter(p=>!p.deleted), rows=byName(c.rows);
    const money=(ws,cols,from)=>{ const R=XLSX.utils.decode_range(ws["!ref"]); for(let r=from;r<=R.e.r;r++) cols.forEach(k=>{ const x=ws[XLSX.utils.encode_cell({r,c:k})]; if(x&&x.t==="n") x.z="#,##0.00"; }); };
    const wb=XLSX.utils.book_new();
    const s=XLSX.utils.aoa_to_sheet([
      ["GCTU MPhil/MSc. Information Technology · January 2026 Cohort"],
      [`${c.title} · Contributions Statement`],
      [`As at ${c.updated} (Ghana time), prepared by ${me}`],
      [],
      ["Target cost (GHS)",c.target],
      ["Total collected (GHS)",c.collected],
      [c.balance<0?"Surplus / buffer (GHS)":"Balance left (GHS)",Math.abs(c.balance)],
      ["Per-student share (GHS)",c.share],
      ["Collected",pct(c)],
      ["Students",c.students],
      ...STATUSES.map(x=>[x,count(c,x)]),
      ...(c.offList?[["From people no longer on the class list (GHS)",c.offList]]:[])
    ]);
    s["!cols"]=[{wch:44},{wch:16}];
    [4,5,6,7,13].forEach(r=>{ const x=s[XLSX.utils.encode_cell({r,c:1})]; if(x) x.z="#,##0.00"; });
    XLSX.utils.book_append_sheet(wb,s,"Summary");
    const t=XLSX.utils.aoa_to_sheet([["No.","Student","Expected (GHS)","Paid (GHS)","Balance (GHS)","Status","Last Payment","Last Reference"],
      ...rows.map((r,i)=>[i+1,r.name,r.expected,r.paid,r.balance,r.status,r.lastDate,r.lastRef]),
      ["","Total","",total(rows,"paid")]]);
    t["!cols"]=[{wch:5},{wch:34},{wch:15},{wch:12},{wch:14},{wch:10},{wch:13},{wch:22}]; money(t,[2,3,4],1);
    XLSX.utils.book_append_sheet(wb,t,"Students");
    const x=XLSX.utils.aoa_to_sheet([["Date","Student","Amount (GHS)","Method","Reference","Recorded By"],
      ...live.map(p=>[p.date,p.name,p.amount,p.method,p.ref,p.by.split("@")[0]])]);
    x["!cols"]=[{wch:12},{wch:34},{wch:14},{wch:15},{wch:24},{wch:20}]; money(x,[2],1);
    XLSX.utils.book_append_sheet(wb,x,"Transactions");
    XLSX.writeFile(wb,`${fileName(c)}.xlsx`);
  }
  const total = (rows,k) => rows.reduce((a,r)=>a+Math.round(r[k]*100),0)/100;
  const byName = rows => rows.slice().sort((a,b)=>a.name.localeCompare(b.name,"en",{sensitivity:"base"}));
  const fileName = c => `${c.title.replace(/[^A-Za-z0-9]+/g,"-").replace(/^-|-$/g,"")||"Levy"}-Contributions-${today()}`;

  window.Contributions = {ghs, pill, pct, day, count, STATUSES, paidRows, owingRows, summary, howToPay, excel, total, byName, fileName};
})();
