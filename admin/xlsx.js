/* Small browser-native OOXML exporter. Strings are always literal inline strings,
   never formulas; ZIP entries use CRC32, native compression and UTF-8. No external scripts or uploads. */
(function(root) {
  'use strict';
  const encoder = new TextEncoder();
  const escape = value => String(value).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
  const table = Array.from({length:256}, (_,i) => { let n=i; for(let k=0;k<8;k++) n=n&1 ? 0xedb88320^(n>>>1) : n>>>1; return n>>>0; });
  function crc32(bytes, initial=0) { let crc=initial^0xffffffff; for(const b of bytes) crc=table[(crc^b)&255]^(crc>>>8); return (crc^0xffffffff)>>>0; }
  function column(index) { let s=''; for(let n=index+1;n;n=Math.floor((n-1)/26)) s=String.fromCharCode(65+(n-1)%26)+s; return s; }
  function cell(value, at, header) {
    if(value == null) return '';
    if(typeof value==='number' && Number.isFinite(value)) return `<c r="${at}" s="2"><v>${value}</v></c>`;
    if(typeof value==='boolean') return `<c r="${at}" t="b"><v>${value?1:0}</v></c>`;
    return `<c r="${at}" t="inlineStr"${header?' s="1"':''}><is><t xml:space="preserve">${escape(String(value).slice(0,32767))}</t></is></c>`;
  }
  const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  async function create(sheets, progress=()=>{}, cancelled=()=>false) {
    const entries=[];
    async function add(name, content) { const chunks=Array.isArray(content)?content.map(x=>typeof x==='string'?encoder.encode(x):x):[encoder.encode(content)]; let crc=0,size=0; for(const chunk of chunks){crc=crc32(chunk,crc);size+=chunk.length;} if(size>0xffffffff) throw Error('엑셀 파일이 너무 큽니다.'); let stored=chunks,method=0; if(typeof CompressionStream==='function'){try { const stream=new Blob(chunks).stream().pipeThrough(new CompressionStream('deflate-raw')); const bytes=new Uint8Array(await new Response(stream).arrayBuffer()); if(bytes.length<size){stored=[bytes];method=8;} }catch{}} const storedSize=stored.reduce((n,b)=>n+b.length,0); entries.push({name:encoder.encode(name),chunks:stored,crc,size,storedSize,method}); }
    let totalRows=0;
    for(let i=0;i<sheets.length;i++) {
      const sheet=sheets[i], width=sheet.headers.length, chunks=[];
      chunks.push(xml+`<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>`+sheet.headers.map((h,c)=>`<col min="${c+1}" max="${c+1}" width="${sheet.widths?.[c]||20}" customWidth="1"/>`).join('')+'</cols><sheetData>');
      let line=1, pending='<row r="1" ht="48" customHeight="1">'+sheet.headers.map((h,c)=>cell(h,column(c)+'1',true)).join('')+'</row>';
      for(const row of sheet.rows()) {
        if(++line>1048576) throw Error('엑셀 시트 최대 행 수를 초과했습니다. 기간을 나눠 내려받아야 합니다.');
        pending+=`<row r="${line}">`+row.map((v,c)=>cell(v,column(c)+line,false)).join('')+'</row>';
        if(line%1000===0){chunks.push(encoder.encode(pending));pending='';progress(sheet.name,line-1);await new Promise(resolve=>setTimeout(resolve,0));if(cancelled())throw Error('다운로드를 취소했습니다.');}
      }
      chunks.push(encoder.encode(pending+`</sheetData><autoFilter ref="A1:${column(width-1)}${line}"/></worksheet>`));
      await add(`xl/worksheets/sheet${i+1}.xml`,chunks);totalRows+=line-1; progress(sheet.name,line-1);
      if(cancelled())throw Error('다운로드를 취소했습니다.');
    }
    await add('[Content_Types].xml',xml+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'+sheets.map((_,i)=>`<Override PartName="/xl/worksheets/sheet${i+1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')+'</Types>');
    await add('_rels/.rels',xml+'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
    await add('xl/workbook.xml',xml+'<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView/></bookViews><sheets>'+sheets.map((s,i)=>`<sheet name="${escape(s.name)}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join('')+'</sheets><calcPr calcId="191029"/></workbook>');
    await add('xl/_rels/workbook.xml.rels',xml+'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+sheets.map((_,i)=>`<Relationship Id="rId${i+1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i+1}.xml"/>`).join('')+`<Relationship Id="rId${sheets.length+1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`);
    await add('xl/styles.xml',xml+'<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="0.#####"/></numFmts><fonts count="2"><font><sz val="11"/><name val="맑은 고딕"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="맑은 고딕"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF24243B"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>');
    const parts=[],central=[];let offset=0,centralSize=0;
    function header(length){const bytes=new Uint8Array(length);return {bytes,view:new DataView(bytes.buffer)};}
    for(const e of entries){const h=header(30);h.view.setUint32(0,0x04034b50,true);h.view.setUint16(4,20,true);h.view.setUint16(6,0x800,true);h.view.setUint16(8,e.method,true);h.view.setUint16(12,0x21,true);h.view.setUint32(14,e.crc,true);h.view.setUint32(18,e.storedSize,true);h.view.setUint32(22,e.size,true);h.view.setUint16(26,e.name.length,true);parts.push(h.bytes,e.name,...e.chunks);
      const c=header(46);c.view.setUint32(0,0x02014b50,true);c.view.setUint16(4,20,true);c.view.setUint16(6,20,true);c.view.setUint16(8,0x800,true);c.view.setUint16(10,e.method,true);c.view.setUint16(14,0x21,true);c.view.setUint32(16,e.crc,true);c.view.setUint32(20,e.storedSize,true);c.view.setUint32(24,e.size,true);c.view.setUint16(28,e.name.length,true);c.view.setUint32(42,offset,true);central.push(c.bytes,e.name);centralSize+=46+e.name.length;offset+=30+e.name.length+e.storedSize;
    }
    if(offset+centralSize>0xffffffff)throw Error('엑셀 파일이 너무 큽니다.');
    const end=header(22);end.view.setUint32(0,0x06054b50,true);end.view.setUint16(8,entries.length,true);end.view.setUint16(10,entries.length,true);end.view.setUint32(12,centralSize,true);end.view.setUint32(16,offset,true);
    return new Blob([...parts,...central,end.bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
  }
  const api={create,crc32};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.BlackholeXlsx=api;
})(globalThis);
