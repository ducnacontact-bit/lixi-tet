// Parse and verify the public NAPAS/EMV payment format, not account ownership.
function fields(text) {
  const result = new Map();
  for (let offset = 0; offset < text.length;) {
    const header = text.slice(offset,offset+4);
    if (!/^\d{4}$/.test(header)) throw Error('Cấu trúc VietQR không hợp lệ.');
    const tag=header.slice(0,2),length=Number(header.slice(2));
    offset+=4;
    // Some bank apps emit empty optional fields (e.g. Techcombank tags 83/84).
    // Required payment fields are validated separately below.
    if (offset+length>text.length || result.has(tag)) throw Error('Cấu trúc VietQR không hợp lệ.');
    result.set(tag,text.slice(offset,offset+length));
    offset+=length;
  }
  return result;
}
export function crc16(text) {
  let crc=0xffff;
  for (const byte of Buffer.from(text,'utf8')) {
    crc^=byte<<8;
    for(let i=0;i<8;i++) crc=((crc<<1)^((crc&0x8000)?0x1021:0))&0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4,'0');
}
export function parseBankQr(text) {
  if (typeof text!=='string' || text.length>2000 || !/6304[0-9A-Fa-f]{4}$/.test(text) || crc16(text.slice(0,-4))!==text.slice(-4).toUpperCase()) throw Error('QR không phải VietQR hợp lệ hoặc dữ liệu đã bị lỗi.');
  const root=fields(text);
  if (root.get('00')!=='01' || root.get('53')!=='704' || root.get('58')!=='VN') throw Error('Hãy chọn QR nhận tiền của ngân hàng Việt Nam.');
  const napas=fields(root.get('38')||'');
  if (napas.get('00')!=='A000000727' || napas.get('02')!=='QRIBFTTA') throw Error('Chỉ hỗ trợ VietQR chuyển tiền đến tài khoản ngân hàng.');
  const account=fields(napas.get('01')||'');
  const bin=account.get('00'),number=account.get('01');
  if (!/^\d{6}$/.test(bin||'') || !/^[a-zA-Z0-9]{1,19}$/.test(number||'')) throw Error('QR không có ngân hàng hoặc tài khoản nhận tiền hợp lệ.');
  const rawAmount=root.get('54');
  if (rawAmount && (!/^\d+(\.0{1,2})?$/.test(rawAmount) || !Number.isSafeInteger(Number(rawAmount)) || Number(rawAmount)<=0)) throw Error('Số tiền có sẵn trong QR không hợp lệ.');
  return {bin,account:number,amount:rawAmount?Number(rawAmount):null};
}
export async function readBankQr(image) {
  let sharp,jsQR;
  try {
    sharp=(await import('sharp')).default;
    jsQR=(await import('jsqr')).default;
  } catch {
    throw Object.assign(Error('Máy chủ chưa cài bộ đọc QR. Vui lòng dùng Nhập STK hoặc liên hệ Đức.'),{status:503});
  }
  try {
    const bytes=Buffer.from(image.slice(image.indexOf(',')+1),'base64');
    const {data,info}=await sharp(bytes,{limitInputPixels:16000000}).rotate().resize({width:1400,height:1400,fit:'inside',withoutEnlargement:true}).flatten({background:'#fff'}).ensureAlpha().raw().toBuffer({resolveWithObject:true});
    const code=jsQR(new Uint8ClampedArray(data),info.width,info.height,{inversionAttempts:'attemptBoth'});
    if (!code) throw Error('Không đọc được QR. Chọn ảnh QR rõ nét từ ứng dụng ngân hàng hoặc nhập STK.');
    return parseBankQr(code.data);
  } catch (error) { throw Object.assign(Error(error.message || 'Không đọc được QR nhận tiền.'),{status:422}); }
}
