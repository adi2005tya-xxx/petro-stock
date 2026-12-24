// English-letter names (customers, workers) shown in Devanagari when the app is in मराठी / हिंदी. Rule based, so it is a good guess, not a spelling authority:
// the stored name is never changed, and a name already typed in Marathi/Hindi is shown as it is.
const WORDS = {
  patil: 'पाटील', sharma: 'शर्मा', singh: 'सिंह', kumar: 'कुमार', shah: 'शाह', gupta: 'गुप्ता', traders: 'ट्रेडर्स', trader: 'ट्रेडर', enterprises: 'एंटरप्रायझेस', enterprise: 'एंटरप्रायझेस',
  transport: 'ट्रान्सपोर्ट', petrol: 'पेट्रोल', diesel: 'डिझेल', pump: 'पंप', motors: 'मोटर्स', agency: 'एजन्सी', stores: 'स्टोअर्स', store: 'स्टोअर', brothers: 'ब्रदर्स', bros: 'ब्रदर्स',
  company: 'कंपनी', sons: 'सन्स', industries: 'इंडस्ट्रीज', logistics: 'लॉजिस्टिक्स', travels: 'ट्रॅव्हल्स', and: 'आणि', co: 'को', mr: 'श्री', shri: 'श्री', mrs: 'सौ', dr: 'डॉ',
  rathod: 'राठोड', jadhav: 'जाधव', pawar: 'पवार', deshmukh: 'देशमुख', kulkarni: 'कुलकर्णी', more: 'मोरे', shinde: 'शिंदे', gaikwad: 'गायकवाड', kasod: 'कासोड', ramesh: 'रमेश', suresh: 'सुरेश',
  sunita: 'सुनीता', prakash: 'प्रकाश', raju: 'राजू', bhavesh: 'भावेश', santosh: 'संतोष', mahalaxmi: 'महालक्ष्मी', sunil: 'सुनील', amit: 'अमित', sachin: 'सचिन', rahul: 'राहुल', sanjay: 'संजय', ajay: 'अजय',
  deepak: 'दीपक', dinesh: 'दिनेश', pradeep: 'प्रदीप', nitin: 'नितीन', manoj: 'मनोज', kiran: 'किरण', vikas: 'विकास', ashok: 'अशोक', anand: 'आनंद', yogesh: 'योगेश', hemant: 'हेमंत', umesh: 'उमेश', pravin: 'प्रवीण',
  sandeep: 'संदीप', mukesh: 'मुकेश', naresh: 'नरेश', devi: 'देवी', bhosale: 'भोसले', vijay: 'विजय', anil: 'अनिल', ganesh: 'गणेश', mahesh: 'महेश', rajesh: 'राजेश', krishna: 'कृष्णा', vishal: 'विशाल', ravi: 'रवी', sai: 'साई', shree: 'श्री', laxmi: 'लक्ष्मी', lakshmi: 'लक्ष्मी',
};
const CONS = [['kshh', 'क्ष'], ['ksh', 'क्ष'], ['chh', 'छ'], ['shh', 'ष'], ['kh', 'ख'], ['gh', 'घ'], ['ch', 'च'], ['jh', 'झ'], ['th', 'थ'], ['dh', 'ध'], ['ph', 'फ'], ['bh', 'भ'], ['sh', 'श'],
  ['k', 'क'], ['g', 'ग'], ['c', 'क'], ['j', 'ज'], ['t', 'त'], ['d', 'द'], ['n', 'न'], ['p', 'प'], ['f', 'फ'], ['b', 'ब'], ['m', 'म'], ['y', 'य'], ['r', 'र'], ['l', 'ल'], ['v', 'व'], ['w', 'व'], ['s', 'स'], ['h', 'ह'], ['q', 'क'], ['x', 'क्स'], ['z', 'ज']];
const VOW = [['aa', 'आ', 'ा'], ['ee', 'ई', 'ी'], ['oo', 'ऊ', 'ू'], ['ai', 'ऐ', 'ै'], ['au', 'औ', 'ौ'], ['ou', 'औ', 'ौ'], ['a', 'अ', ''], ['i', 'इ', 'ि'], ['u', 'उ', 'ु'], ['e', 'ए', 'े'], ['o', 'ओ', 'ो']];
const HAL = '्';

function word(w) {
  const lw = w.toLowerCase();
  if (WORDS[lw]) return WORDS[lw];
  let out = '', i = 0, prevCons = false;
  while (i < lw.length) {
    const rest = lw.slice(i);
    const c = CONS.find(([k]) => rest.startsWith(k));
    if (c) { if (prevCons) out += HAL; out += c[1]; i += c[0].length; prevCons = true; continue; }
    const v = VOW.find(([k]) => rest.startsWith(k));
    if (v) {
      const last = i + v[0].length >= lw.length;
      if (!prevCons) out += v[1];
      else if (v[0] === 'a') { if (last) out += 'ा'; }                      // "a" inside a name is the built-in vowel; at the end it is long (Sunita → सुनीता)
      else if (last && v[0] === 'i') out += 'ी';
      else if (last && v[0] === 'u') out += 'ू';
      else out += v[2];
      i += v[0].length; prevCons = false; continue;
    }
    out += lw[i]; i += 1; prevCons = false;
  }
  return out;
}

export function translit(name) {
  return String(name).replace(/[A-Za-z]+/g, (w) => word(w));
}

// Names the screens have received from the server (customers, workers …), remembered so they can be shown in Devanagari wherever they appear.
const names = new Map();
let rx = null, version = 0;
export function noteNames(data, depth = 0) {
  if (!data || depth > 4) return;
  if (Array.isArray(data)) { for (const x of data.slice(0, 2000)) noteNames(x, depth + 1); return; }
  if (typeof data !== 'object') return;
  for (const k of ['name', 'customer_name', 'worker_name', 'staff_name']) {
    const v = data[k];
    if (typeof v === 'string' && v.length > 2 && v.length < 60 && /^[A-Za-z][A-Za-z .&'-]*$/.test(v) && !names.has(v)) { names.set(v, translit(v)); rx = null; version++; }
  }
  for (const v of Object.values(data)) if (v && typeof v === 'object') noteNames(v, depth + 1);
}
export function nameVersion() { return version; }
export function swapNames(s) {
  if (!names.size) return s;
  if (!rx) rx = new RegExp([...names.keys()].sort((a, b) => b.length - a.length).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g');
  return s.replace(rx, (m) => names.get(m) || m);
}
