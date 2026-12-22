// Small translation table (English, Hindi, Marathi). The language comes from localStorage "lang" (en | hi | mr), else the phone's language.
const T = {
  en: {
    'tank.title': 'Tank readings', 'tank.help': 'Put the dip stick in and type where the fuel mark ends.', 'tank.label': 'Tank reading (cm)', 'tank.fuelIn': 'Fuel in tank',
    'tank.saving': 'Saving…', 'tank.saved': 'Saved ✓', 'tank.offline': 'Saved on phone · will sync', 'tank.last': 'Last shift: {litres} L', 'tank.capacity': 'Capacity {cap} L',
    'tank.full': '{pct}% full', 'tank.sold': 'sold about {l} L since last shift', 'tank.up': 'Stock went up by {l} L', 'tank.range': 'Must be between 0 and {max} cm.',
    'tank.ok': 'Looks right ✓', 'tank.unusual': 'Unusual · check the stick again', 'tank.tanker': 'Stock went up by {l} L. Did a tanker come?', 'tank.approx': 'Approximate · add dip chart',
    'tank.simple': 'Simple view', 'tank.picture': 'Show picture', 'tank.next': 'Next: {name}', 'tank.aria': '{name} filled to {cm} cm, about {l} litres', 'tank.number': 'Tank {n} · {fuel}',
    'tank.empty': 'Type a reading to see the tank fill', 'tank.format': 'Type the reading like 150.7 (cm, then mm after the point)',
  },
  hi: {
    'tank.title': 'टैंक रीडिंग', 'tank.help': 'डिप स्टिक डालें और जहाँ तेल का निशान खत्म हो वह लिखें।', 'tank.label': 'टैंक रीडिंग (सेमी)', 'tank.fuelIn': 'टैंक में तेल',
    'tank.saving': 'सेव हो रहा है…', 'tank.saved': 'सेव हुआ ✓', 'tank.offline': 'फोन में सेव · बाद में सिंक होगा', 'tank.last': 'पिछली शिफ्ट: {litres} लीटर', 'tank.capacity': 'क्षमता {cap} लीटर',
    'tank.full': '{pct}% भरा', 'tank.sold': 'पिछली शिफ्ट से लगभग {l} लीटर बिका', 'tank.up': 'स्टॉक {l} लीटर बढ़ा', 'tank.range': '0 और {max} सेमी के बीच होना चाहिए।',
    'tank.ok': 'सही लग रहा है ✓', 'tank.unusual': 'असामान्य · स्टिक फिर से जाँचें', 'tank.tanker': 'स्टॉक {l} लीटर बढ़ा। क्या टैंकर आया था?', 'tank.approx': 'अनुमानित · डिप चार्ट जोड़ें',
    'tank.simple': 'सरल दृश्य', 'tank.picture': 'चित्र दिखाएँ', 'tank.next': 'आगे: {name}', 'tank.aria': '{name} {cm} सेमी तक भरा, लगभग {l} लीटर', 'tank.number': 'टैंक {n} · {fuel}',
    'tank.empty': 'टैंक भरता देखने के लिए रीडिंग लिखें', 'tank.format': 'रीडिंग ऐसे लिखें 150.7 (सेमी, फिर बिंदु के बाद मिमी)',
  },
  mr: {
    'tank.title': 'टाकी रीडिंग', 'tank.help': 'डिप स्टिक टाका आणि इंधनाची खूण जिथे संपते ते लिहा.', 'tank.label': 'टाकी रीडिंग (सेमी)', 'tank.fuelIn': 'टाकीतील इंधन',
    'tank.saving': 'सेव्ह होत आहे…', 'tank.saved': 'सेव्ह झाले ✓', 'tank.offline': 'फोनमध्ये सेव्ह · नंतर सिंक होईल', 'tank.last': 'मागील शिफ्ट: {litres} लिटर', 'tank.capacity': 'क्षमता {cap} लिटर',
    'tank.full': '{pct}% भरलेली', 'tank.sold': 'मागील शिफ्टपासून सुमारे {l} लिटर विकले', 'tank.up': 'साठा {l} लिटरने वाढला', 'tank.range': '0 ते {max} सेमी दरम्यान असावे.',
    'tank.ok': 'बरोबर दिसते ✓', 'tank.unusual': 'असामान्य · स्टिक पुन्हा तपासा', 'tank.tanker': 'साठा {l} लिटरने वाढला. टँकर आला होता का?', 'tank.approx': 'अंदाजे · डिप चार्ट जोडा',
    'tank.simple': 'साधे दृश्य', 'tank.picture': 'चित्र दाखवा', 'tank.next': 'पुढे: {name}', 'tank.aria': '{name} {cm} सेमी पर्यंत भरलेली, सुमारे {l} लिटर', 'tank.number': 'टाकी {n} · {fuel}',
    'tank.empty': 'टाकी भरताना पाहण्यासाठी रीडिंग लिहा', 'tank.format': 'रीडिंग असे लिहा 150.7 (सेमी, नंतर बिंदूनंतर मिमी)',
  },
};
export function lang() { try { const l = localStorage.getItem('lang') || navigator.language || 'en'; return T[l.slice(0, 2)] ? l.slice(0, 2) : 'en'; } catch { return 'en'; } }
export function tr(key, vars) { const s = (T[lang()][key] ?? T.en[key] ?? key); return vars ? s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? '')) : s; }
