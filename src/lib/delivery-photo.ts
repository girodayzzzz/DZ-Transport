const maxPdfBytes=2*1024*1024;
const supportedTypes=new Set(['image/jpeg','image/png','image/webp']);

// Draw one upright image in the printable area of an A4 page.
function photoPdf(jpeg:Uint8Array,width:number,height:number) {
 const encoder=new TextEncoder();
 const chunks:Uint8Array[]=[];
 let bytes=0;
 const append=(data:string|Uint8Array)=>{
  const chunk=typeof data==='string'?encoder.encode(data):data;
  bytes+=chunk.byteLength;
  chunks.push(chunk);
 };
 append('%PDF-1.4\n');
 append(Uint8Array.of(37,226,227,207,211,10));
 const offsets=[0];
 const object=(id:number,...parts:(string|Uint8Array)[])=>{
  offsets.push(bytes);
  append(id+' 0 obj\n');
  for(const part of parts) append(part);
  append('\nendobj\n');
 };
 const pageWidth=595,pageHeight=842,margin=24;
 const scale=Math.min((pageWidth-2*margin)/width,(pageHeight-2*margin)/height);
 const w=width*scale,h=height*scale;
 const content='q\n'+[w,0,0,h,(pageWidth-w)/2,(pageHeight-h)/2].map(n=>n.toFixed(2)).join(' ')+' cm\n/Photo Do\nQ\n';
 object(1,'<< /Type /Catalog /Pages 2 0 R >>');
 object(2,'<< /Type /Pages /Count 1 /Kids [3 0 R] >>');
 object(3,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Photo 4 0 R >> >> /Contents 5 0 R >>');
 object(4,'<< /Type /XObject /Subtype /Image /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode'
  +' /Width '+width+' /Height '+height+' /Length '+jpeg.byteLength+' >>\nstream\n',jpeg,'\nendstream');
 object(5,'<< /Length '+content.length+' >>\nstream\n'+content+'endstream');
 const xref=bytes;
 append('xref\n0 6\n0000000000 65535 f \n');
 for(const offset of offsets.slice(1)) append(String(offset).padStart(10,'0')+' 00000 n \n');
 append('trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n');
 const pdf=new Uint8Array(bytes);
 let offset=0;
 for(const chunk of chunks) {
  pdf.set(chunk,offset);
  offset+=chunk.byteLength;
 }
 return new File([pdf],'delivery-proof.pdf',{type:'application/pdf'});
}

export async function deliveryPhotoToPdf(file:File) {
 if(!supportedTypes.has(file.type) || !file.size || file.size>20*1024*1024) throw Error('Unsupported delivery photo');
 const bitmap=await createImageBitmap(file);
 try {
  const scale=Math.min(1,1800/Math.max(bitmap.width,bitmap.height));
  const canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(bitmap.width*scale));
  canvas.height=Math.max(1,Math.round(bitmap.height*scale));
  const context=canvas.getContext('2d',{alpha:false});
  if(!context) throw Error('Cannot render delivery photo');
  context.fillStyle='#fff';
  context.fillRect(0,0,canvas.width,canvas.height);
  context.drawImage(bitmap,0,0,canvas.width,canvas.height);
  for(const quality of [.84,.65,.45]) {
   const jpeg=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));
   if(!jpeg || jpeg.type!=='image/jpeg') throw Error('Cannot encode delivery photo');
   if(jpeg.size>=maxPdfBytes) continue;
   const pdf=photoPdf(new Uint8Array(await jpeg.arrayBuffer()),canvas.width,canvas.height);
   if(pdf.size<=maxPdfBytes) return pdf;
  }
  throw Error('Delivery photo exceeds PDF size limit');
 } finally {
  bitmap.close();
 }
}
