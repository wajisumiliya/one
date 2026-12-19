// Minimal dependency-free OOXML workbook. All values are inline strings; no formulas.
const encode=s=>new TextEncoder().encode(s);
const esc=s=>String(s??'').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
function crc(b){let c=0xffffffff;for(const x of b){c^=x;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0)}return (c^0xffffffff)>>>0}
function zip(files){let pos=0,dir=[],out=[];for(const [name,body] of Object.entries(files)){
 const n=encode(name),b=encode(body),sum=crc(b),h=new Uint8Array(30),d=new DataView(h.buffer);
 d.setUint32(0,0x04034b50,true);d.setUint16(4,20,true);d.setUint32(14,sum,true);d.setUint32(18,b.length,true);d.setUint32(22,b.length,true);d.setUint16(26,n.length,true);
 const c=new Uint8Array(46),v=new DataView(c.buffer);
 v.setUint32(0,0x02014b50,true);v.setUint16(4,20,true);v.setUint16(6,20,true);v.setUint32(16,sum,true);v.setUint32(20,b.length,true);v.setUint32(24,b.length,true);v.setUint16(28,n.length,true);v.setUint32(42,pos,true);
 out.push(h,n,b);dir.push(c,n);pos+=h.length+n.length+b.length;
 }
 const size=dir.reduce((s,b)=>s+b.length,0),tail=new Uint8Array(22),t=new DataView(tail.buffer);
 t.setUint32(0,0x06054b50,true);t.setUint16(8,Object.keys(files).length,true);t.setUint16(10,Object.keys(files).length,true);t.setUint32(12,size,true);t.setUint32(16,pos,true);
 const result=new Uint8Array(pos+size+tail.length);let j=0;for(const b of [...out,...dir,tail]){result.set(b,j);j+=b.length}return result;
}
export function excel(rows){
 const x='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
 const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main',rel='http://schemas.openxmlformats.org/package/2006/relationships',office='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
 return zip({
 '[Content_Types].xml':x+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
 '_rels/.rels':x+'<Relationships xmlns="'+rel+'"><Relationship Id="rId1" Type="'+office+'/officeDocument" Target="xl/workbook.xml"/></Relationships>',
 'xl/workbook.xml':x+'<workbook xmlns="'+ns+'" xmlns:r="'+office+'"><sheets><sheet name="Account register" sheetId="1" r:id="rId1"/></sheets></workbook>',
 'xl/_rels/workbook.xml.rels':x+'<Relationships xmlns="'+rel+'"><Relationship Id="rId1" Type="'+office+'/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
 'xl/worksheets/sheet1.xml':x+'<worksheet xmlns="'+ns+'"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="2" width="18" customWidth="1"/><col min="3" max="7" width="30" customWidth="1"/><col min="8" max="8" width="14" customWidth="1"/></cols><sheetData>'+rows.map((r,i)=>'<row r="'+(i+1)+'">'+r.map((v,j)=>'<c r="'+String.fromCharCode(65+j)+(i+1)+'" t="inlineStr"><is><t xml:space="preserve">'+esc(v)+'</t></is></c>').join('')+'</row>').join('')+'</sheetData><autoFilter ref="A1:H'+rows.length+'"/></worksheet>'
 });
}
