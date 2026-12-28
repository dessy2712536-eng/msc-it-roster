/* PDF registers with GCTU letterhead (uses jsPDF + jsPDF-AutoTable, loaded in admin.html) */
(function(){
  const BLUE=[11,79,168], INK=[28,28,30], GREY=[108,108,112], LINE=[210,210,215];
  const COLOR={Present:[30,123,52], Absent:[201,0,26], Excused:[168,82,0]};
  const ORG="GHANA COMMUNICATION TECHNOLOGY UNIVERSITY";
  const SCHOOL="School of Graduate Studies and Research · Department of Information Technology";
  const PROG="MPhil/MSc. Information Technology · January 2026 Cohort";

  let logoCache;
  async function logo(){
    if(logoCache!==undefined) return logoCache;
    try{
      const img=await new Promise((res,rej)=>{ const i=new Image(); i.onload=()=>res(i); i.onerror=rej; i.src="assets/gctu-logo.png?v=1"; });
      const c=document.createElement("canvas"); const s=256; c.width=s; c.height=s;
      const k=Math.min(s/img.naturalWidth, s/img.naturalHeight); const w=img.naturalWidth*k, h=img.naturalHeight*k;
      c.getContext("2d").drawImage(img,(s-w)/2,(s-h)/2,w,h);
      logoCache=c.toDataURL("image/png");
    }catch(e){ logoCache=null; }
    return logoCache;
  }
  const ready = () => !!(window.jspdf && window.jspdf.jsPDF && window.jspdf.jsPDF.API.autoTable);

  function letterhead(doc, L, title){
    const W=doc.internal.pageSize.getWidth(), M=14;
    if(L) doc.addImage(L,"PNG",M,10,20,20);
    else { doc.setFillColor(...BLUE); doc.roundedRect(M,10,20,20,3,3,"F"); doc.setTextColor(255); doc.setFont("helvetica","bold"); doc.setFontSize(7); doc.text("GCTU",M+10,21.5,{align:"center"}); }
    const x=M+25;
    doc.setTextColor(...INK); doc.setFont("helvetica","bold"); doc.setFontSize(12); doc.text(ORG,x,15);
    doc.setFont("helvetica","normal"); doc.setFontSize(8.5); doc.setTextColor(...GREY); doc.text(SCHOOL,x,20);
    doc.setTextColor(...BLUE); doc.setFont("helvetica","bold"); doc.text(PROG + " · " + ((window.TIMETABLE||{}).semester||""),x,25);
    doc.setDrawColor(...BLUE); doc.setLineWidth(.6); doc.line(M,33,W-M,33);
    doc.setTextColor(...INK); doc.setFontSize(15); doc.setFont("helvetica","bold"); doc.text(title,M,43);
    return 48;
  }
  function details(doc, y, pairs){
    const body=[]; for(let i=0;i<pairs.length;i+=2){ const a=pairs[i], b=pairs[i+1]||["",""]; body.push([a[0].toUpperCase(),String(a[1]??"")||"—",b[0].toUpperCase(),b[0]?(String(b[1]??"")||"—"):""]); }
    doc.autoTable({startY:y, body, theme:"plain", margin:{left:14,right:14},
      styles:{font:"helvetica",fontSize:9,cellPadding:{top:1.2,bottom:1.2,left:0,right:3},textColor:INK,valign:"top"},
      columnStyles:{0:{cellWidth:30,fontStyle:"bold",textColor:GREY,fontSize:7.5},1:{cellWidth:61},2:{cellWidth:30,fontStyle:"bold",textColor:GREY,fontSize:7.5},3:{cellWidth:"auto"}}});
    return doc.lastAutoTable.finalY+2;
  }
  function footers(doc, who){
    const n=doc.getNumberOfPages(), W=doc.internal.pageSize.getWidth(), H=doc.internal.pageSize.getHeight();
    const stamp=new Date().toLocaleString("en-GB",{day:"numeric",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit"});
    for(let i=1;i<=n;i++){ doc.setPage(i); doc.setFontSize(7.5); doc.setTextColor(...GREY); doc.setFont("helvetica","normal");
      doc.text(`Generated ${stamp}${who?` by ${who}`:""} · GCTU MPhil/MSc IT Class Portal`,14,H-8);
      doc.text(`Page ${i} of ${n}`,W-14,H-8,{align:"right"}); }
  }
  const tableStyle = {
    theme:"grid", styles:{font:"helvetica",fontSize:8.5,cellPadding:1.8,lineColor:LINE,lineWidth:.15,textColor:INK},
    headStyles:{fillColor:BLUE,textColor:255,fontStyle:"bold"}, alternateRowStyles:{fillColor:[247,247,250]}, margin:{left:14,right:14,bottom:16}
  };
  const fmtDate = iso => { const m=/^(\d{4})-(\d{2})-(\d{2})/.exec(iso||""); if(!m) return iso||""; return new Date(+m[1],+m[2]-1,+m[3]).toLocaleDateString("en-GB",{weekday:"long",day:"numeric",month:"long",year:"numeric"}); };
  const safeName = s => String(s).replace(/[^A-Za-z0-9]+/g,"-").replace(/^-|-$/g,"");

  /* One class: attendance sheet with signatures */
  async function classRegister({session, rows, marks, by, me}){
    const L=await logo();
    const doc=new window.jspdf.jsPDF({unit:"mm",format:"a4"});
    let y=letterhead(doc,L,"Class Attendance Register");
    const c=window.TIMETABLE && window.TIMETABLE.find(session.course);
    const counts={Present:0,Absent:0,Excused:0};
    rows.forEach(r=>{ const v=marks[r.idx]; if(counts[v]!=null) counts[v]++; });
    y=details(doc,y,[
      ["Course", session.course], ["Date", fmtDate(session.date)],
      ["Lecturer", c?c.lecturer:""], ["Time", c?window.TIMETABLE.time(c):""],
      ["Venue", c&&c.venue?c.venue:""], ["Topic", session.topic||""],
      ["Taken by", (by||"").split("@")[0]], ["Summary", `${counts.Present} present · ${counts.Absent} absent · ${counts.Excused} excused · ${rows.length} students`]
    ]);
    doc.autoTable({...tableStyle, startY:y+2,
      head:[["No.","Name","Index No.","Status"]],
      body:rows.map((r,i)=>[i+1,r.name,r.idx,marks[r.idx]||"Not marked"]),
      columnStyles:{0:{cellWidth:12,halign:"right"},2:{cellWidth:32},3:{cellWidth:30,fontStyle:"bold"}},
      didParseCell:d=>{ if(d.section==="body"&&d.column.index===3&&COLOR[d.cell.raw]) d.cell.styles.textColor=COLOR[d.cell.raw]; }
    });
    let sy=doc.lastAutoTable.finalY+18; const H=doc.internal.pageSize.getHeight();
    if(sy>H-30){ doc.addPage(); sy=30; }
    doc.setDrawColor(...INK); doc.setLineWidth(.3); doc.setFontSize(8.5); doc.setTextColor(...GREY);
    [["Lecturer's signature",14],["Class rep's signature",80],["Date",146]].forEach(([t,x])=>{ doc.line(x,sy,x+50,sy); doc.text(t,x,sy+4.5); });
    footers(doc, me);
    doc.save(`Register-${safeName(session.course.split(" · ")[0])}-${session.date}.pdf`);
  }

  /* All classes (optionally one course): students × classes grid with totals */
  async function fullRegister({sessions, rows, matrix, course, me}){
    const L=await logo();
    const S=sessions.slice().sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:0);
    const doc=new window.jspdf.jsPDF({unit:"mm",format:"a4",orientation:S.length>6?"landscape":"portrait"});
    let y=letterhead(doc,L, course ? "Course Attendance Register" : "Attendance Register · All Courses");
    const c=course && window.TIMETABLE && window.TIMETABLE.find(course);
    let tp=0,ta=0; S.forEach(s=>{ const m=matrix[s.id]||{}; Object.values(m).forEach(v=>{ if(v==="Present")tp++; else if(v==="Absent")ta++; }); });
    const pairs = course
      ? [["Course",course],["Lecturer",c?c.lecturer:""],["Schedule",c?`${window.TIMETABLE.DAYS[c.day]} ${window.TIMETABLE.time(c)}`:""],["Venue",c&&c.venue?c.venue:""],["Classes held",S.length],["Average attendance",(tp+ta)?Math.round(tp/(tp+ta)*100)+"%":"—"]]
      : [["Courses",[...new Set(S.map(s=>s.course.split(" · ")[0]))].join(", ")],["Classes held",S.length],["Students",rows.length],["Average attendance",(tp+ta)?Math.round(tp/(tp+ta)*100)+"%":"—"]];
    y=details(doc,y,pairs);
    const head=["No.","Name","Index No.",...S.map(s=>{ const d=/^(\d{4})-(\d{2})-(\d{2})/.exec(s.date); const lbl=d?`${+d[3]}/${+d[2]}`:s.date; return course?lbl:`${lbl}\n${s.course.split(" · ")[0]}`; }),"P","A","E","%"];
    const body=rows.map((r,i)=>{ let p=0,a=0,e=0; const cells=S.map(s=>{ const v=(matrix[s.id]||{})[r.idx]||""; if(v==="Present")p++; else if(v==="Absent")a++; else if(v==="Excused")e++; return v?v[0]:""; });
      return [i+1,r.name,r.idx,...cells,p,a,e,(p+a)?Math.round(p/(p+a)*100)+"%":"—"]; });
    const first=3, last=first+S.length;
    doc.autoTable({...tableStyle, startY:y+2, head:[head], body,
      styles:{...tableStyle.styles, fontSize:S.length>10?6.8:8, cellPadding:1.4, halign:"center"},
      columnStyles:{0:{cellWidth:9,halign:"right"},1:{halign:"left",cellWidth:S.length>10?42:52},2:{cellWidth:22}},
      didParseCell:d=>{
        if(d.section!=="body") return;
        const i=d.column.index;
        if(i>=first&&i<last){ const k={P:"Present",A:"Absent",E:"Excused"}[d.cell.raw]; if(k){ d.cell.styles.textColor=COLOR[k]; d.cell.styles.fontStyle="bold"; } }
        if(i===head.length-1){ const n=parseInt(d.cell.raw,10); if(!isNaN(n)){ d.cell.styles.fontStyle="bold"; d.cell.styles.textColor=n>=75?COLOR.Present:n>=50?COLOR.Excused:COLOR.Absent; } }
      }
    });
    const ky=doc.lastAutoTable.finalY+6; doc.setFontSize(7.5); doc.setTextColor(...GREY);
    doc.text("Key: P = Present · A = Absent · E = Excused. Attendance % = Present ÷ (Present + Absent); excused classes are not counted.",14,ky);
    footers(doc, me);
    doc.save(`Register-${course?safeName(course.split(" · ")[0]):"All-Courses"}-${new Date().toISOString().slice(0,10)}.pdf`);
  }

  /* Thesis topics: Date, Index No., Full Name, Programme, Thesis Topic */
  async function thesisList({rows, title, me, deadline}){
    const L=await logo();
    const doc=new window.jspdf.jsPDF({unit:"mm",format:"a4",orientation:"landscape"});
    let y=letterhead(doc,L,title||"Student Thesis Topics");
    const sub=rows.filter(r=>r.topic);
    y=details(doc,y,[
      ["Students listed",rows.length],["Topics submitted",sub.length],
      ["MPhil",sub.filter(r=>r.programme==="MPhil").length],["MSc",sub.filter(r=>r.programme==="MSc").length],
      ...(deadline?[["Deadline",deadline],["",""]]:[])
    ]);
    const d = iso => { const m=/^(\d{4})-(\d{2})-(\d{2})/.exec(iso||""); return m?new Date(+m[1],+m[2]-1,+m[3]).toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"numeric"}):""; };
    doc.autoTable({...tableStyle, startY:y+2,
      head:[["No.","Date","Index No.","Full Name","Programme","Thesis Topic"]],
      body:rows.map((r,i)=>[i+1, d(r.thesisUpdated||r.thesisSubmitted)||"—", r.idx, r.name, r.programme||"—", r.topic||"Not submitted"]),
      styles:{...tableStyle.styles, fontSize:9, cellPadding:2.2, valign:"top"},
      columnStyles:{0:{cellWidth:11,halign:"right"},1:{cellWidth:25},2:{cellWidth:27},3:{cellWidth:58,fontStyle:"bold"},4:{cellWidth:23},5:{cellWidth:"auto"}},
      didParseCell:c=>{ if(c.section==="body"&&c.column.index===5&&c.cell.raw==="Not submitted"){ c.cell.styles.textColor=GREY; c.cell.styles.fontStyle="italic"; } }
    });
    footers(doc, me);
    doc.save(`Thesis-Topics-${new Date().toISOString().slice(0,10)}.pdf`);
  }

  /* Textbook chapters: Index No., Name, Textbook, Chapter No., Topic */
  async function chapterList({rows, title, course, me}){
    const L=await logo();
    const doc=new window.jspdf.jsPDF({unit:"mm",format:"a4",orientation:"landscape"});
    let y=letterhead(doc,L,title||"Textbook Chapter Assignments");
    const has=rows.filter(r=>r.chapter);
    const book=t=>String(t||"").replace(/\s*[–—]\s*/g," - ");
    const books=[...new Set(has.map(r=>book(r.chapter.textbook)))].sort();
    const cn=course||"IT Project and Change Management";
    const tc=((window.TIMETABLE||{}).courses||[]).find(c=>c.title.toLowerCase()===cn.toLowerCase());
    y=details(doc,y,[["Course",tc?`${tc.code} · ${tc.title}`:cn],["Lecturer",tc?tc.lecturer:""],["Students listed",rows.length],["",""],
      ...books.map(b=>[b.split(" - ")[0],(n=>`${b.split(" - ").slice(1).join(" - ")} (${n} student${n===1?"":"s"})`)(has.filter(r=>book(r.chapter.textbook)===b).length)])]);
    doc.autoTable({...tableStyle, startY:y+2,
      head:[["No.","Index No.","Full Name","Textbook","Chapter","Topic"]],
      body:rows.map((r,i)=>{ const c=r.chapter; return [i+1, r.idx, r.name, c?book(c.textbook):"—", c?c.chapter:"—", c?c.topic:"Not assigned"]; }),
      styles:{...tableStyle.styles, fontSize:9, cellPadding:2.2, valign:"top"},
      columnStyles:{0:{cellWidth:11,halign:"right"},1:{cellWidth:27},2:{cellWidth:58,fontStyle:"bold"},3:{cellWidth:80},4:{cellWidth:18,halign:"center"},5:{cellWidth:"auto"}},
      didParseCell:c=>{ if(c.section==="body"&&c.column.index===5&&c.cell.raw==="Not assigned"){ c.cell.styles.textColor=GREY; c.cell.styles.fontStyle="italic"; } }
    });
    footers(doc, me);
    doc.save(`IT-Project-and-Change-Management-Chapters-${new Date().toISOString().slice(0,10)}.pdf`);
  }

  /* Contributions statement: totals, student by student, then every payment.
     Made to be shared with the class, so it leaves out index numbers and notes. */
  async function contributions({c, me}){
    const C=window.Contributions, {ghs}=C, amt=n=>ghs(n).slice(4);
    const L=await logo();
    const doc=new window.jspdf.jsPDF({unit:"mm",format:"a4"});
    let y=letterhead(doc,L,`${c.title} · Contributions Statement`);
    const rows=C.byName(c.rows), live=c.payments.filter(p=>!p.deleted);
    y=details(doc,y,[
      ["Target cost",ghs(c.target)],["As at",`${C.day(c.updated)}, ${c.updated.slice(11,16)}`],
      ["Collected",`${ghs(c.collected)} (${C.pct(c)})`],["Per student",ghs(c.share)],
      [c.balance<0?"Surplus":"Balance left",ghs(Math.abs(c.balance))],["Students",C.STATUSES.map(s=>`${C.count(c,s)} ${s.toLowerCase()}`).join(" · ")]
    ]);
    const W=doc.internal.pageSize.getWidth()-28;
    doc.setFillColor(230,230,235); doc.roundedRect(14,y+1,W,3,1.5,1.5,"F");
    const w=W*Math.min(100,c.pct)/100;
    if(w>=3){ doc.setFillColor(...(c.balance<=0?COLOR.Present:BLUE)); doc.roundedRect(14,y+1,w,3,1.5,1.5,"F"); }
    const heading=(t,at)=>{ if(at>doc.internal.pageSize.getHeight()-40){ doc.addPage(); at=20; } doc.setFont("helvetica","bold"); doc.setFontSize(11); doc.setTextColor(...INK); doc.text(t,14,at); return at+3; };
    const tone={Paid:COLOR.Present,Partial:COLOR.Excused,Unpaid:COLOR.Absent};
    y=heading("Student contributions",y+12);
    doc.autoTable({...tableStyle, startY:y,
      head:[["No.","Student","Expected","Paid","Balance","Status","Last payment"]],
      body:rows.map((r,i)=>[i+1,r.name,amt(r.expected),amt(r.paid),amt(r.balance),r.status,C.day(r.lastDate)||"—"]),
      foot:[["","Total (GHS)","",amt(C.total(rows,"paid")),"","",""]], showFoot:"lastPage",
      footStyles:{fillColor:[235,240,248],textColor:INK,fontStyle:"bold"},
      columnStyles:{0:{cellWidth:11,halign:"right"},2:{cellWidth:23,halign:"right"},3:{cellWidth:23,halign:"right"},4:{cellWidth:23,halign:"right"},5:{cellWidth:18,fontStyle:"bold"},6:{cellWidth:26}},
      didParseCell:d=>{ if(d.section!=="body"&&d.column.index>=2&&d.column.index<=4) d.cell.styles.halign="right";
        if(d.section==="body"&&d.column.index===5) d.cell.styles.textColor=tone[d.cell.raw]; }
    });
    y=doc.lastAutoTable.finalY;
    if(c.offList){ doc.setFont("helvetica","normal"); doc.setFontSize(8); doc.setTextColor(...GREY); doc.text(`Total collected also includes ${ghs(c.offList)} from people no longer on the class list.`,14,y+5); y+=5; }
    y=heading("Transactions",y+11);
    doc.autoTable({...tableStyle, startY:y,
      head:[["Date","Student","Amount (GHS)","Method","Reference","Recorded by"]],
      body:live.length?live.map(p=>[C.day(p.date),p.name,amt(p.amount),p.method,p.ref||"—",p.by.split("@")[0]]):[[{content:"No payments recorded yet.",colSpan:6,styles:{halign:"center",textColor:GREY}}]],
      columnStyles:{0:{cellWidth:23},2:{cellWidth:25,halign:"right"},3:{cellWidth:26},4:{cellWidth:33},5:{cellWidth:31}},
      didParseCell:d=>{ if(d.section==="head"&&d.column.index===2) d.cell.styles.halign="right"; }
    });
    footers(doc, me);
    doc.save(`${C.fileName(c)}.pdf`);
  }

  /* One list on its own: everyone who has sent money, or (owing) those who still have something to pay.
     The paid list never mentions the share or a balance, so part payments aren't singled out.
     Like the statement, no index numbers. The PDF and the JPG below are both drawn from this.
     right: columns lined up on the right · pdf / jpg: column widths, 0 for the one that takes the rest */
  function listData(c, kind){
    const C=window.Contributions, {ghs}=C, amt=n=>ghs(n).slice(4), owing=kind==="owing";
    if(kind==="expenses") return {
      title:`${c.title} · Expenses`,
      pairs:[["Expenses listed",c.expenses.length],["As at",`${C.day(c.updated)}, ${c.updated.slice(11,16)}`]],
      head:["No.","Spent on","Date","Amount (GHS)"], right:[0,3], pdf:[11,0,30,34], jpg:[70,0,200,210],
      body:c.expenses.map((x,i)=>[i+1,x.what,C.day(x.date),amt(x.amount)]),
      foot:[["","Total expenses","",amt(c.spent)],["","Money collected","",amt(c.collected)],["",c.cashLeft<0?"Overspent by":"Money left after expenses","",amt(Math.abs(c.cashLeft))]],
      file:C.fileName(c).replace("-Contributions-","-Expenses-")
    };
    const rows=owing?C.owingRows(c):C.paidRows(c), part=C.count(c,"Partial"), sum=k=>amt(C.total(rows,k));
    return {
      title:`${c.title} · ${owing?"Not Yet Paid":"Paid"}`,
      pairs:[
        ["Students listed",`${rows.length} of ${c.students}`],["As at",`${C.day(c.updated)}, ${c.updated.slice(11,16)}`],
        ...(owing?[["Per student",ghs(c.share)],["Still to pay",ghs(C.total(rows,"balance"))]]:[["Total paid",ghs(C.total(rows,"paid"))]]),
        ...(owing&&part?[["Part-paid",`${part} student${part===1?"":"s"}`]]:[])
      ],
      head:owing?["No.","Student","Paid so far (GHS)","Balance (GHS)","Status"]:["No.","Student","Paid (GHS)","Last payment"],
      body:rows.map((r,i)=>owing?[i+1,r.name,amt(r.paid),amt(r.balance),r.status]:[i+1,r.name,amt(r.paid),C.day(r.lastDate)]),
      foot:[owing?["","Total",sum("paid"),sum("balance"),""]:["","Total",sum("paid"),""]],
      right:owing?[0,2,3]:[0,2], pdf:owing?[11,0,32,32,22]:[11,0,32,32], jpg:owing?[70,0,210,190,130]:[70,0,210,200],
      file:C.fileName(c).replace("-Contributions-",owing?"-Not-Paid-":"-Paid-")
    };
  }
  const statusTone = s => s==="Partial"?COLOR.Excused:COLOR.Absent;
  async function contributionList({c, kind, me}){
    const L=await logo(), T=listData(c,kind);
    const doc=new window.jspdf.jsPDF({unit:"mm",format:"a4"});
    const y=details(doc,letterhead(doc,L,T.title),T.pairs);
    doc.autoTable({...tableStyle, startY:y+2, head:[T.head], body:T.body, foot:T.foot, showFoot:"lastPage",
      footStyles:{fillColor:[235,240,248],textColor:INK,fontStyle:"bold"},
      columnStyles:Object.fromEntries(T.pdf.map((w,i)=>[i,{cellWidth:w||"auto",fontStyle:i===4?"bold":"normal"}])),
      didParseCell:d=>{ if(T.right.includes(d.column.index)) d.cell.styles.halign="right";
        if(d.section==="body"&&d.column.index===4) d.cell.styles.textColor=statusTone(d.cell.raw); }
    });
    footers(doc, me);
    doc.save(`${T.file}.pdf`);
  }

  /* The same list as one picture, however long, so it can go straight into a WhatsApp chat */
  async function contributionImage({c, kind, me}){
    const L=await logo(), T=listData(c,kind);
    const W=1240, M=56, ROW=46, rgb=a=>`rgb(${a.join(",")})`;
    const pairRows=Math.ceil(T.pairs.length/2), top=258+pairRows*36+20, H=top+ROW*(T.body.length+1+T.foot.length)+70;
    const cv=document.createElement("canvas"); cv.width=W; cv.height=H;
    const g=cv.getContext("2d");
    // maxWidth squeezes a very long name instead of letting it run into the next column
    const text=(t,x,y,{size=22,bold=false,color=INK,align="left",max}={})=>{ g.font=`${bold?"700 ":""}${size}px Inter, Helvetica, Arial, sans-serif`; g.fillStyle=typeof color==="string"?color:rgb(color); g.textAlign=align; g.fillText(String(t),x,y,max); };
    const box=(x,y,w,h,color)=>{ g.fillStyle=rgb(color); g.fillRect(x,y,w,h); };
    g.textBaseline="alphabetic"; box(0,0,W,H,[255,255,255]);
    if(L){ const i=new Image(); i.src=L; await i.decode(); g.drawImage(i,M,36,112,112); }
    text(ORG,M+136,72,{size:29,bold:true,max:W-2*M-136});
    text(SCHOOL,M+136,104,{size:20,color:GREY,max:W-2*M-136});
    text(`${PROG} · ${(window.TIMETABLE||{}).semester||""}`,M+136,136,{size:20,bold:true,color:BLUE,max:W-2*M-136});
    box(M,166,W-2*M,4,BLUE);
    text(T.title,M,224,{size:36,bold:true,max:W-2*M});
    T.pairs.forEach(([k,v],i)=>{ const x=i%2?W/2+10:M, y=272+Math.floor(i/2)*36; text(k.toUpperCase(),x,y,{size:17,bold:true,color:GREY}); text(v,x+190,y,{size:22}); });
    // left edge and width of each column
    const inner=W-2*M, widths=T.jpg.slice();
    widths[1]=inner-widths.reduce((a,b)=>a+b,0);
    const right=i=>T.right.includes(i);
    const line=(cells,y,opt)=>{ let x=M; cells.forEach((t,i)=>{ const o=opt(i); text(t,right(i)?x+widths[i]-14:x+14,y+31,{...o,align:right(i)?"right":"left",max:widths[i]-24}); x+=widths[i]; }); };
    let y=top;
    box(M,y,inner,ROW,BLUE); line(T.head,y,()=>({size:20,bold:true,color:"#fff"})); y+=ROW;
    T.body.forEach((r,n)=>{
      if(n%2) box(M,y,inner,ROW,[247,247,250]);
      line(r,y,i=>({bold:i===4,color:i===4?statusTone(r[4]):INK})); y+=ROW; box(M,y-1,inner,1,LINE);
    });
    T.foot.forEach(r=>{ box(M,y,inner,ROW,[235,240,248]); line(r,y,()=>({bold:true})); y+=ROW; });
    text(`Generated${me?` by ${me}`:""} · GCTU MPhil/MSc IT Class Portal`,M,y+40,{size:17,color:GREY});
    const blob=await new Promise((res,rej)=>cv.toBlob(b=>b?res(b):rej(new Error("no image")),"image/jpeg",.92));
    const a=document.createElement("a"); a.href=URL.createObjectURL(blob); a.download=`${T.file}.jpg`;
    document.body.appendChild(a); a.click(); setTimeout(()=>{ URL.revokeObjectURL(a.href); a.remove(); },500);
  }

  window.RegisterPDF={ready, classRegister, fullRegister, thesisList, chapterList, contributions, contributionList, contributionImage};
})();
