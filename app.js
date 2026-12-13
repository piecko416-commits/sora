(() => {
  const { A4_PAGE, ZOOM, getA4DisplaySize, getLogicalPoint } = window.CanvasModel;
  const CanvasHistory = window.CanvasHistory;
  'use strict';

  const DB_NAME = 'HandScriptPrototypeDB';
  const DB_VER = 1;
  const LS_KEY = 'handscript_proto_v1';
  const MAX_DOCUMENT_BYTES = 25 * 1024 * 1024;
  const GEMINI_API_KEY_STORAGE = 'handscript_gemini_api_key_v1';
  const GEMINI_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent';
  const GEMINI_ATTACHMENT_MAX_BYTES = 20 * 1024 * 1024;

  const COMBINING_SET = new Set(['ั', 'ิ', 'ี', 'ึ', 'ื', 'ุ', 'ู', 'ฺ', '็', '่', '้', '๊', '๋', '์', 'ํ']);
  const ABOVE_VOWELS = new Set([0x0E31, 0x0E34, 0x0E35, 0x0E36, 0x0E37, 0x0E47, 0x0E4D]);
  const TONE_MARKS = new Set([0x0E48, 0x0E49, 0x0E4A, 0x0E4B, 0x0E4C, 0x0E4E]);
  const BELOW_MARKS = new Set([0x0E38, 0x0E39, 0x0E3A]);
  const THAI_TALL_RIGHT_BASES = new Set([0x0E1B, 0x0E1D, 0x0E1F, 0x0E2C]); // ป ฝ ฟ ฬ
  const THAI_CENTER_RATIO_BASES = new Map([
    [0x0E07, 0.60],
    [0x0E23, 0.55],
    [0x0E27, 0.55],
    [0x0E2D, 0.70],
    [0x0E2E, 0.70]
  ]);
  const THAI_NARROW_TONES = new Set([0x0E48, 0x0E47, 0x0E4C, 0x0E4D]);
  const THAI_UPPER_VOWELS = new Set([0x0E31, 0x0E34, 0x0E35, 0x0E36, 0x0E37]);

  const THAI_MARK = {
    gapLevel1: 0.07,
    gapLevel2: 0.05,
    gapMin: 0.02,
    overhangLevel1: 0.02,
    overhangLevel2: 0.03,
    tailGap: 0.06,
    jitter: 0.02
  };

  function buildSpecs(chars, category) {
    return chars.map(ch => ({
      codepoint: ch.codePointAt(0),
      char: ch,
      category,
      isCombining: COMBINING_SET.has(ch)
    }));
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, ch => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    })[ch]);
  }

  const CHARACTER_SET = [
    ...buildSpecs(['ก', 'ข', 'ค', 'ฆ', 'ง', 'จ', 'ฉ', 'ช', 'ซ', 'ฌ', 'ญ', 'ฎ', 'ฏ', 'ฐ', 'ฑ', 'ฒ', 'ณ', 'ด', 'ต', 'ถ', 'ท', 'ธ', 'น', 'บ', 'ป', 'ผ', 'ฝ', 'พ', 'ฟ', 'ภ', 'ม', 'ย', 'ร', 'ล', 'ว', 'ศ', 'ษ', 'ส', 'ห', 'ฬ', 'อ', 'ฮ'], 'thai_consonants'),
    ...buildSpecs(['ะ', 'ั', 'า', 'ำ', 'ิ', 'ี', 'ึ', 'ื', 'ุ', 'ู', 'เ', 'แ', 'โ', 'ใ', 'ไ'], 'thai_vowels'),
    ...buildSpecs(['่', '้', '๊', '๋', '็', '์', 'ฺ'], 'thai_tones'),
    ...buildSpecs('ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split(''), 'latin_uppercase'),
    ...buildSpecs('abcdefghijklmnopqrstuvwxyz'.split(''), 'latin_lowercase'),
    ...buildSpecs('0123456789'.split(''), 'digits'),
    ...buildSpecs(['!', '"', '#', '$', '%', '&', "'", '(', ')', '*', '+', ',', '-', '.', '/', ':', ';', '<', '=', '>', '?', '@', '[', '\\', ']', '^', '_', '`', '{', '|', '}', '~', '€', '£', '¥', '₹', '¢', '©', '®', '™', '°', '•', '…', '—'], 'symbols')
  ];

  const CATEGORIES = [
    { id: 'thai_consonants', th: 'พยัญชนะไทย', en: 'Thai Consonants' },
    { id: 'thai_vowels', th: 'สระไทย', en: 'Thai Vowels' },
    { id: 'thai_tones', th: 'วรรณยุกต์และเครื่องหมาย', en: 'Tone & Diacritic Marks' },
    { id: 'latin_uppercase', th: 'A–Z', en: 'Uppercase A–Z' },
    { id: 'latin_lowercase', th: 'a–z', en: 'Lowercase a–z' },
    { id: 'digits', th: 'ตัวเลข 0–9', en: 'Digits 0–9' },
    { id: 'symbols', th: 'สัญลักษณ์', en: 'Symbols' }
  ];

  const PAPER_STYLES = [
    { id: 'blank', th: 'กระดาษเปล่า', en: 'Blank' },
    { id: 'ruled', th: 'มีเส้นบรรทัด', en: 'Ruled' },
    { id: 'grid', th: 'ตารางกริด', en: 'Grid' }
  ];

  const I18N = {
    th: {
      nav_annotate: 'เขียนทับไฟล์ (PNG/JPG)',
      nav_preview: 'ทดลองพิมพ์ลายมือ',
      nav_studio: 'สตูดิโอวาดตัวอักษร',
      nav_library: 'คลังฟอนต์ (JSON)',
      active_font_label: 'ชุดลายมือที่ใช้งาน',
      annotate_title: 'เขียนทับเอกสาร (PNG / JPG)',
      annotate_sub: 'นำเข้าไฟล์ภาพแล้วเพิ่มกล่องข้อความลายมือวางตรงจุดที่ต้องการได้ทันที',
      preview_title: 'ทดลองพิมพ์และจำลองลายมือ',
      preview_sub: 'พิมพ์ข้อความ ลองสุ่มความต่างของลายมือ และส่งออกเป็นภาพ PNG ได้ทันที',
      studio_title: 'สตูดิโอวาดอักขระ',
      studio_sub: 'วาดตัวอักษรหลายรูปแบบต่อหนึ่งตัว เพื่อให้ระบบสลับลายมือไม่ให้ซ้ำกัน',
      library_title: 'คลังชุดลายมือ',
      library_sub: 'จัดการชุดลายมือ ผสมหลายชุดเข้าด้วยกัน และนำเข้า/ส่งออกเป็นไฟล์ .JSON',
      lang_btn: 'TH / EN'
    },
    en: {
      nav_annotate: 'Annotate (PNG/JPG)',
      nav_preview: 'Handwriting Preview',
      nav_studio: 'Writing Studio',
      nav_library: 'Font Library (JSON)',
      active_font_label: 'Active Handwriting Set',
      annotate_title: 'Annotate File (PNG / JPG)',
      annotate_sub: 'Import PNG or JPG files and place editable handwriting textboxes anywhere.',
      preview_title: 'Handwriting Preview & Variation',
      preview_sub: 'Type text, tune natural stroke variation, and export directly to PNG.',
      studio_title: 'Character Writing Studio',
      studio_sub: 'Draw multiple variations per glyph so the layout engine avoids repetition.',
      library_title: 'Handwriting Library',
      library_sub: 'Manage font sets, mix multiple sets together, and import/export .JSON files.',
      lang_btn: 'TH / EN'
    }
  };

  // --- Original Procedural Starter Handwriting Glyphs (96x120 cell coordinates) ---
  // Creates lightweight sample strokes + 2 slightly perturbed instances per starter character.
  function makeStarterGlyph(ch, cat, polylines) {
    const cp = ch.codePointAt(0);
    const makeInst = (idx, dx, dy, scaleY) => ({
      id: `starter_${cp}_${idx}`,
      strokes: polylines.map((pts, si) => ({
        id: `st_${cp}_${idx}_${si}`,
        width: 3.2,
        points: pts.map(([x, y], pi) => ({
          x: Number((x + dx + Math.sin(pi * 1.3 + idx) * 0.9).toFixed(2)),
          y: Number((88.8 - (88.8 - y) * scaleY + dy + Math.cos(pi * 1.1 + idx) * 0.7).toFixed(2)),
          pressure: 0.52
        }))
      })),
      createdAt: '2026-01-01T00:00:00Z'
    });
    const inst0 = makeInst(0, 0, 0, 1.0);
    const inst1 = makeInst(1, 1.4, -0.8, 0.97);
    return {
      codepoint: cp,
      character: ch,
      category: cat,
      canvasWidth: 96,
      canvasHeight: 120,
      strokes: inst0.strokes,
      instances: [inst0, inst1],
      activeInstanceIdx: 0,
      isCompleted: true,
      updatedAt: '2026-01-01T00:00:00Z'
    };
  }

  const LATIN_UPPERCASE_STARTER_PATHS = {
    A: [[[32, 88], [34, 48], [48, 30], [62, 48], [64, 88]], [[37, 64], [59, 64]]],
    B: [[[34, 88], [34, 32], [51, 32], [62, 40], [60, 53], [50, 59], [34, 59], [52, 59], [63, 68], [62, 80], [52, 88], [34, 88]]],
    C: [[[63, 40], [53, 32], [41, 34], [33, 47], [33, 73], [42, 86], [55, 87], [64, 79]]],
    D: [[[34, 88], [34, 32], [48, 32], [61, 43], [64, 61], [61, 77], [49, 88], [34, 88]]],
    E: [[[61, 33], [35, 33], [35, 88], [62, 88]], [[36, 60], [56, 60]]],
    F: [[[61, 33], [35, 33], [35, 88]], [[36, 60], [56, 60]]],
    G: [[[63, 41], [53, 32], [41, 34], [33, 48], [33, 73], [42, 86], [57, 86], [64, 78], [64, 61], [51, 61]]],
    I: [[[38, 33], [58, 33]], [[48, 34], [48, 87]], [[38, 88], [58, 88]]],
    J: [[[40, 33], [61, 33], [61, 74], [56, 85], [45, 88], [35, 82], [33, 73]]],
    K: [[[35, 33], [35, 88]], [[62, 34], [39, 59], [64, 88]]],
    L: [[[35, 33], [35, 88], [63, 88]]],
    M: [[[32, 88], [32, 33], [48, 58], [64, 33], [64, 88]]],
    N: [[[34, 88], [34, 33], [62, 88], [62, 33]]],
    O: [[[48, 31], [37, 35], [32, 48], [33, 73], [42, 86], [54, 86], [63, 74], [63, 48], [57, 35], [48, 31]]],
    P: [[[35, 88], [35, 33], [52, 33], [62, 42], [62, 52], [53, 61], [36, 61]]],
    Q: [[[48, 31], [37, 35], [32, 48], [33, 73], [42, 86], [54, 86], [63, 74], [63, 48], [57, 35], [48, 31]], [[53, 75], [68, 91]]],
    R: [[[35, 88], [35, 33], [52, 33], [62, 42], [62, 52], [53, 61], [36, 61]], [[49, 61], [65, 88]]],
    S: [[[62, 39], [52, 32], [41, 34], [34, 42], [37, 53], [57, 62], [63, 72], [57, 84], [45, 88], [34, 82]]],
    T: [[[31, 33], [65, 33]], [[48, 34], [48, 88]]],
    U: [[[34, 33], [34, 72], [39, 84], [49, 88], [59, 83], [63, 72], [63, 33]]],
    V: [[[32, 33], [47, 88], [50, 88], [65, 33]]],
    W: [[[30, 33], [38, 88], [46, 61], [54, 88], [63, 33]]],
    X: [[[34, 33], [62, 88]], [[62, 33], [34, 88]]],
    Y: [[[32, 33], [48, 58], [64, 33]], [[48, 58], [48, 88]]],
    Z: [[[34, 33], [63, 33], [34, 88], [64, 88]]]
  };

  const LATIN_LOWERCASE_STARTER_PATHS = {
    b: [[[36, 34], [36, 88], [40, 78], [49, 70], [59, 74], [63, 83], [59, 90], [48, 92], [38, 86]]],
    c: [[[61, 73], [53, 69], [43, 71], [36, 78], [36, 86], [44, 92], [55, 91], [62, 87]]],
    d: [[[60, 34], [60, 88], [56, 78], [47, 70], [38, 74], [34, 83], [39, 90], [50, 92], [59, 86]]],
    f: [[[57, 35], [49, 33], [43, 41], [43, 89]], [[35, 57], [58, 57]]],
    g: [[[60, 72], [60, 103], [54, 108], [44, 105], [37, 96]], [[60, 78], [54, 71], [44, 70], [36, 77], [36, 87], [43, 92], [54, 91], [60, 84]]],
    h: [[[36, 34], [36, 90]], [[37, 78], [47, 70], [57, 73], [61, 81], [61, 91]]],
    j: [[[56, 56], [56, 101], [50, 108], [42, 104]], [[56, 39], [56, 41]]],
    k: [[[37, 34], [37, 91]], [[61, 71], [39, 82], [63, 92]]],
    m: [[[34, 72], [34, 91]], [[35, 79], [43, 71], [51, 75], [52, 91]], [[52, 79], [60, 71], [66, 76], [66, 91]]],
    p: [[[37, 72], [37, 107]], [[38, 79], [47, 71], [57, 73], [62, 81], [59, 89], [49, 92], [38, 86]]],
    q: [[[60, 72], [60, 107]], [[59, 79], [50, 71], [40, 73], [36, 82], [39, 90], [49, 92], [59, 86]]],
    r: [[[37, 72], [37, 91]], [[38, 80], [47, 71], [58, 72]]],
    v: [[[34, 72], [46, 91], [51, 91], [64, 72]]],
    w: [[[32, 72], [39, 91], [45, 80], [52, 91], [60, 72]]],
    x: [[[36, 72], [61, 91]], [[61, 72], [36, 91]]],
    y: [[[35, 72], [47, 96], [56, 72]], [[47, 96], [42, 106], [35, 105]]],
    z: [[[37, 72], [61, 72], [37, 91], [62, 91]]]
  };

  const DIGIT_STARTER_PATHS = {
    '0': [[[48, 32], [39, 37], [35, 50], [35, 73], [41, 86], [51, 89], [60, 82], [62, 57], [59, 39], [48, 32]]],
    '1': [[[39, 43], [49, 33], [49, 88]], [[39, 88], [61, 88]]],
    '2': [[[35, 44], [42, 34], [54, 33], [62, 41], [60, 51], [35, 86], [63, 86]]],
    '3': [[[37, 37], [48, 32], [59, 38], [60, 48], [50, 58], [60, 66], [61, 79], [52, 88], [39, 86], [34, 80]]],
    '4': [[[54, 88], [54, 33], [34, 68], [64, 68]]],
    '5': [[[61, 34], [39, 34], [37, 57], [51, 55], [61, 64], [61, 78], [52, 88], [39, 86], [34, 81]]],
    '6': [[[59, 36], [48, 33], [38, 42], [34, 63], [36, 79], [45, 88], [56, 86], [62, 77], [59, 66], [50, 60], [38, 64], [35, 71]]],
    '7': [[[34, 34], [64, 34], [44, 88]]],
    '8': [[[48, 32], [38, 36], [37, 47], [48, 58], [59, 50], [60, 39], [48, 32]], [[48, 58], [36, 67], [37, 80], [48, 89], [60, 82], [61, 69], [48, 58]]],
    '9': [[[58, 59], [47, 62], [37, 56], [36, 45], [42, 35], [53, 34], [61, 43], [62, 59], [58, 78], [48, 87], [38, 85]]]
  };

  const SYMBOL_STARTER_PATHS = {
    '!': [[[48, 31], [48, 72]], [[48, 86], [49, 87], [48, 88], [47, 87], [48, 86]]],
    '"': [[[40, 34], [39, 48]], [[57, 34], [56, 48]]],
    '#': [[[42, 32], [37, 88]], [[58, 32], [53, 88]], [[33, 51], [64, 51]], [[31, 70], [62, 70]]],
    '$': [[[59, 38], [51, 33], [41, 35], [36, 43], [39, 52], [57, 63], [61, 73], [55, 84], [44, 88], [35, 82]], [[49, 27], [49, 94]]],
    '%': [[[36, 38], [37, 39], [36, 40], [35, 39], [36, 38]], [[60, 78], [61, 79], [60, 80], [59, 79], [60, 78]], [[35, 87], [62, 34]]],
    '&': [[[61, 88], [40, 61], [36, 50], [41, 40], [50, 40], [54, 47], [46, 58], [38, 68], [39, 80], [49, 88], [61, 77], [66, 69]]],
    "'": [[[49, 34], [47, 48]]],
    '(': [[[54, 32], [44, 43], [39, 60], [44, 78], [55, 89]]],
    ')': [[[41, 32], [52, 44], [57, 61], [52, 78], [41, 89]]],
    '*': [[[48, 39], [48, 79]], [[32, 49], [64, 69]], [[64, 49], [32, 69]]],
    '+': [[[48, 44], [48, 82]], [[31, 63], [65, 63]]],
    ',': [[[49, 82], [46, 93], [41, 98]]],
    '-': [[[33, 63], [63, 63]]],
    '.': [[[48, 84], [50, 84], [49, 86], [47, 86], [48, 84]]],
    '/': [[[34, 90], [62, 31]]],
    ':': [[[48, 48], [50, 48], [49, 50], [47, 50], [48, 48]], [[48, 80], [50, 80], [49, 82], [47, 82], [48, 80]]],
    ';': [[[48, 47], [50, 47], [49, 49], [47, 49], [48, 47]], [[49, 78], [46, 90], [41, 95]]],
    '<': [[[61, 43], [36, 62], [61, 82]]],
    '=': [[[33, 54], [63, 54]], [[33, 72], [63, 72]]],
    '>': [[[35, 43], [60, 62], [35, 82]]],
    '?': [[[36, 43], [42, 34], [54, 34], [62, 42], [59, 52], [48, 62], [48, 72]], [[48, 86], [50, 86], [49, 88], [47, 88], [48, 86]]],
    '@': [[[61, 74], [60, 56], [54, 50], [43, 51], [37, 59], [39, 70], [47, 75], [56, 72], [60, 65], [61, 52], [61, 79], [67, 82], [72, 75], [72, 53], [64, 38], [48, 32], [34, 39], [28, 54], [29, 75], [42, 89], [61, 88]]],
    '[': [[[55, 32], [39, 32], [39, 90], [55, 90]]],
    '\\': [[[34, 31], [62, 90]]],
    ']': [[[40, 32], [56, 32], [56, 90], [40, 90]]],
    '^': [[[34, 53], [48, 35], [62, 53]]],
    '_': [[[32, 90], [64, 90]]],
    '`': [[[43, 33], [53, 43]]],
    '{': [[[56, 32], [47, 36], [47, 54], [39, 62], [47, 69], [47, 86], [56, 90]]],
    '|': [[[48, 28], [48, 94]]],
    '}': [[[40, 32], [49, 36], [49, 54], [57, 62], [49, 69], [49, 86], [40, 90]]],
    '~': [[[32, 61], [40, 54], [49, 59], [57, 67], [64, 59]]],
    '€': [[[62, 39], [53, 32], [42, 35], [35, 47], [35, 73], [43, 86], [55, 87], [63, 79]], [[31, 55], [56, 55]], [[30, 68], [55, 68]]],
    '£': [[[59, 38], [51, 32], [42, 36], [39, 47], [43, 57], [51, 63], [45, 70], [40, 85], [64, 85]], [[34, 61], [57, 61]]],
    '¥': [[[32, 34], [48, 57], [64, 34]], [[48, 57], [48, 88]], [[35, 68], [61, 68]], [[35, 78], [61, 78]]],
    '₹': [[[36, 43], [62, 43]], [[36, 55], [59, 55]], [[48, 34], [48, 58], [41, 61], [36, 57]], [[43, 61], [63, 88]]],
    '¢': [[[61, 43], [53, 36], [43, 37], [36, 47], [36, 73], [44, 84], [54, 84], [62, 77]], [[49, 29], [49, 91]]],
    '©': [[[48, 31], [36, 35], [30, 47], [30, 73], [39, 85], [56, 86], [65, 75], [65, 47], [58, 35], [48, 31]], [[57, 48], [51, 43], [43, 45], [39, 54], [39, 66], [45, 73], [53, 73], [58, 68]]],
    '®': [[[48, 31], [36, 35], [30, 47], [30, 73], [39, 85], [56, 86], [65, 75], [65, 47], [58, 35], [48, 31]], [[41, 74], [41, 47], [51, 47], [57, 52], [55, 59], [45, 60]], [[49, 60], [58, 74]]],
    '™': [[[33, 35], [51, 35]], [[42, 36], [42, 57]], [[56, 57], [56, 36], [65, 51], [73, 36], [73, 57]]],
    '°': [[[48, 33], [42, 35], [40, 42], [44, 48], [51, 48], [56, 42], [54, 36], [48, 33]]],
    '•': [[[47, 59], [42, 63], [47, 68], [53, 64], [47, 59]]],
    '…': [[[30, 83], [32, 83], [31, 85], [29, 85], [30, 83]], [[47, 83], [49, 83], [48, 85], [46, 85], [47, 83]], [[64, 83], [66, 83], [65, 85], [63, 85], [64, 83]]],
    '—': [[[27, 62], [69, 62]]]
  };

  const THAI_STARTER_PATHS = {
    'ฆ': [[[46, 49], [42, 54], [47, 59], [52, 54], [47, 49], [37, 43], [34, 62], [35, 88]], [[37, 43], [51, 36], [63, 45], [64, 88]], [[47, 73], [55, 78], [47, 84]]],
    'ฉ': [[[48, 65], [44, 61], [48, 57], [52, 61], [47, 66], [36, 84], [34, 62], [38, 42], [53, 38], [62, 52], [62, 88]], [[53, 30], [65, 26]]],
    'ช': [[[38, 44], [34, 40], [38, 36], [42, 40], [39, 50], [34, 70], [36, 87], [51, 88], [63, 84], [63, 43]]],
    'ซ': [[[39, 45], [35, 41], [39, 37], [43, 41], [39, 52], [35, 72], [38, 87], [53, 88], [63, 80], [62, 45]], [[56, 32], [66, 27]]],
    'ฌ': [[[37, 44], [33, 40], [37, 36], [41, 40], [38, 52], [34, 72], [36, 88]], [[38, 66], [49, 56], [59, 62], [59, 83], [55, 88], [51, 84], [57, 80]]],
    'ญ': [[[35, 43], [31, 47], [35, 51], [39, 47], [36, 43], [36, 82], [43, 88], [56, 87], [62, 81], [60, 44]], [[48, 87], [48, 99], [58, 103], [67, 98]]],
    'ฎ': [[[46, 62], [42, 66], [46, 70], [50, 66], [45, 62], [35, 76], [36, 88], [34, 52], [46, 38], [62, 46], [63, 88]], [[54, 35], [64, 26]]],
    'ฏ': [[[46, 62], [42, 66], [46, 70], [50, 66], [44, 62], [35, 76], [35, 88], [34, 48], [43, 37], [49, 43], [56, 37], [63, 49], [63, 88]], [[58, 34], [67, 24]]],
    'ฐ': [[[35, 43], [31, 47], [35, 51], [39, 47], [36, 43], [35, 88], [49, 88], [62, 82], [62, 44]], [[45, 65], [57, 60], [65, 67], [61, 76], [50, 77]]],
    'ฑ': [[[35, 43], [31, 47], [35, 51], [39, 47], [36, 43], [36, 88], [47, 57], [58, 43], [63, 56], [63, 88]], [[48, 75], [57, 79], [50, 86]]],
    'ฒ': [[[35, 43], [31, 47], [35, 51], [39, 47], [36, 43], [36, 88], [47, 57], [58, 43], [63, 56], [63, 88]], [[45, 66], [57, 62], [63, 69], [56, 76], [46, 74]]],
    'ณ': [[[35, 43], [31, 47], [35, 51], [39, 47], [36, 43], [35, 86], [51, 88], [62, 81], [62, 42]], [[47, 83], [49, 98], [60, 101], [67, 96]]],
    'ถ': [[[36, 44], [32, 41], [35, 37], [40, 41], [38, 52], [33, 72], [35, 86], [52, 88], [62, 86], [62, 40]], [[48, 66], [57, 62], [62, 69], [57, 76], [47, 75]]],
    'ธ': [[[36, 42], [32, 46], [36, 50], [40, 46], [37, 42], [37, 88], [48, 58], [59, 43], [63, 56], [63, 77]], [[62, 77], [56, 86], [46, 84]]],
    'ผ': [[[34, 43], [30, 47], [34, 51], [38, 47], [35, 43], [35, 88], [48, 58], [61, 43], [64, 56], [64, 88]]],
    'ฝ': [[[34, 43], [30, 47], [34, 51], [38, 47], [35, 43], [35, 88], [48, 58], [61, 43], [64, 56], [64, 88]], [[52, 35], [65, 27]]],
    'พ': [[[34, 43], [30, 47], [34, 51], [38, 47], [35, 43], [35, 88], [45, 58], [51, 43], [56, 57], [63, 43], [65, 56], [65, 88]]],
    'ฟ': [[[34, 43], [30, 47], [34, 51], [38, 47], [35, 43], [35, 88], [45, 58], [51, 43], [56, 57], [63, 43], [65, 56], [65, 88]], [[54, 34], [67, 26]]],
    'ภ': [[[47, 57], [43, 61], [47, 65], [51, 61], [46, 57], [35, 73], [36, 87], [49, 89], [62, 82], [62, 43]], [[49, 89], [49, 99], [59, 101], [66, 96]]],
    'ศ': [[[48, 84], [44, 80], [48, 76], [52, 80], [48, 86], [36, 74], [35, 52], [48, 39], [61, 50], [62, 88]], [[49, 38], [56, 27], [64, 34]]],
    'ษ': [[[48, 84], [44, 80], [48, 76], [52, 80], [48, 86], [36, 74], [35, 52], [48, 39], [61, 50], [62, 88]], [[49, 38], [56, 27], [64, 34]], [[51, 62], [57, 68], [53, 74]]],
    'ฬ': [[[48, 84], [44, 80], [48, 76], [52, 80], [48, 86], [36, 74], [35, 52], [48, 39], [61, 50], [62, 88]], [[59, 57], [68, 61], [65, 70], [58, 69]]],
    'ฮ': [[[35, 42], [31, 46], [35, 50], [39, 46], [36, 42], [36, 88], [46, 58], [58, 44], [62, 58], [62, 83], [58, 87], [54, 83], [59, 79]], [[48, 38], [54, 31], [61, 37]]],
    'ำ': [[[33, 34], [38, 29], [43, 34], [38, 39], [33, 34]], [[43, 43], [57, 40], [63, 49], [63, 88]]],
    'ึ': [[[33, 32], [61, 32], [58, 24], [45, 22], [33, 27], [33, 32]], [[43, 18], [48, 14], [53, 18]]],
    'ื': [[[32, 32], [62, 32], [58, 23], [44, 21], [32, 27], [32, 32]], [[39, 17], [43, 13]], [[52, 17], [56, 13]]],
    'โ': [[[35, 43], [31, 47], [35, 51], [39, 47], [36, 43], [36, 88]], [[37, 42], [44, 36], [54, 38], [61, 48], [62, 88]]],
    'ใ': [[[35, 43], [31, 47], [35, 51], [39, 47], [36, 43], [36, 88]], [[38, 40], [46, 35], [56, 40], [62, 53], [58, 69], [48, 78], [40, 72]]],
    'ไ': [[[35, 43], [31, 47], [35, 51], [39, 47], [36, 43], [36, 88]], [[42, 38], [50, 34], [59, 40], [62, 53], [62, 88]]],
    '็': [[[38, 29], [44, 34], [50, 28], [56, 34], [62, 27]]],
    'ฺ': [[[41, 94], [45, 98], [50, 94], [54, 99], [54, 108]]]
  };

  function createStarterProject() {
    const rawGlyphs = {
      'ก': ['thai_consonants', [[[33, 88], [33, 62], [35, 48], [41, 44], [36, 40], [45, 36], [56, 39], [63, 50], [64, 88]]]],
      'ข': ['thai_consonants', [[[36, 44], [32, 41], [35, 37], [40, 41], [38, 52], [33, 72], [35, 86], [52, 88], [62, 86], [62, 40]]]],
      'ค': ['thai_consonants', [[[47, 52], [43, 56], [47, 60], [51, 56], [46, 51], [36, 44], [33, 64], [34, 88]], [[36, 44], [49, 37], [62, 46], [63, 88]]]],
      'ง': ['thai_consonants', [[[56, 42], [52, 45], [56, 49], [60, 45], [57, 41], [58, 70], [58, 88], [34, 66]]]],
      'จ': ['thai_consonants', [[[48, 66], [44, 62], [48, 58], [52, 62], [47, 68], [36, 86], [34, 64], [38, 42], [53, 38], [62, 52], [62, 88]]]],
      'ด': ['thai_consonants', [[[47, 62], [43, 66], [47, 70], [51, 66], [45, 62], [35, 76], [36, 88], [34, 52], [46, 38], [62, 46], [63, 88]]]],
      'ต': ['thai_consonants', [[[46, 62], [42, 66], [46, 70], [50, 66], [44, 62], [35, 76], [35, 88], [34, 48], [43, 37], [49, 43], [56, 37], [63, 49], [63, 88]]]],
      'ท': ['thai_consonants', [[[35, 42], [31, 45], [35, 49], [39, 45], [36, 42], [36, 88], [46, 56], [58, 42], [62, 54], [62, 88]]]],
      'น': ['thai_consonants', [[[35, 42], [31, 46], [35, 50], [39, 46], [36, 42], [36, 86], [56, 86], [60, 81], [56, 77], [52, 82], [61, 86], [61, 40]]]],
      'บ': ['thai_consonants', [[[35, 42], [31, 46], [35, 50], [39, 46], [36, 42], [35, 86], [62, 86], [62, 40]]]],
      'ป': ['thai_consonants', [[[35, 42], [31, 46], [35, 50], [39, 46], [36, 42], [35, 86], [62, 86], [62, 20]]]],
      'ม': ['thai_consonants', [[[35, 42], [31, 46], [35, 50], [39, 46], [36, 42], [36, 86], [39, 82], [35, 78], [33, 84], [58, 86], [62, 40]]]],
      'ย': ['thai_consonants', [[[36, 44], [32, 47], [36, 51], [40, 47], [36, 44], [35, 62], [45, 64], [35, 76], [38, 87], [62, 87], [62, 40]]]],
      'ร': ['thai_consonants', [[[44, 84], [40, 80], [44, 76], [48, 80], [44, 86], [42, 66], [36, 52], [42, 40], [58, 40]]]],
      'ล': ['thai_consonants', [[[48, 84], [44, 80], [48, 76], [52, 80], [48, 86], [36, 74], [35, 52], [48, 39], [61, 50], [62, 88]]]],
      'ว': ['thai_consonants', [[[52, 84], [48, 80], [52, 76], [56, 80], [52, 86], [62, 64], [58, 44], [44, 39], [36, 46]]]],
      'ส': ['thai_consonants', [[[48, 84], [44, 80], [48, 76], [52, 80], [48, 86], [36, 74], [35, 52], [48, 39], [61, 50], [62, 88]], [[56, 42], [67, 30]]]],
      'ห': ['thai_consonants', [[[35, 42], [31, 46], [35, 50], [39, 46], [36, 42], [36, 88], [46, 58], [58, 44], [62, 58], [62, 83], [58, 87], [54, 83], [59, 79]]]],
      'อ': ['thai_consonants', [[[48, 60], [44, 64], [48, 68], [52, 64], [47, 59], [35, 70], [36, 86], [54, 88], [63, 74], [61, 46], [48, 38], [35, 46]]]],
      'า': ['thai_vowels', [[[36, 43], [52, 39], [60, 48], [60, 88]]]],
      'ะ': ['thai_vowels', [[[38, 46], [34, 50], [38, 54], [42, 50], [58, 52]], [[38, 72], [34, 76], [38, 80], [42, 76], [58, 78]]]],
      'ั': ['thai_vowels', [[[36, 30], [44, 34], [54, 28], [58, 22], [54, 19], [50, 24]]]],
      'ิ': ['thai_vowels', [[[32, 32], [62, 32], [58, 22], [44, 20], [32, 26], [32, 32]]]],
      'ี': ['thai_vowels', [[[32, 32], [62, 32], [58, 22], [44, 20], [32, 26], [32, 32]], [[59, 32], [61, 18]]]],
      'ุ': ['thai_vowels', [[[45, 96], [42, 99], [45, 102], [48, 99], [48, 109]]]],
      'ู': ['thai_vowels', [[[40, 96], [37, 99], [40, 102], [43, 99], [43, 108], [56, 108], [56, 98]]]],
      'เ': ['thai_vowels', [[[48, 84], [44, 80], [48, 76], [52, 80], [48, 86], [47, 40]]]],
      'แ': ['thai_vowels', [[[36, 84], [32, 80], [36, 76], [40, 80], [36, 86], [35, 40]], [[58, 84], [54, 80], [58, 76], [62, 80], [58, 86], [57, 40]]]],
      '่': ['thai_tones', [[[48, 18], [48, 34]]]],
      '้': ['thai_tones', [[[42, 24], [39, 27], [43, 30], [47, 26], [52, 20], [56, 33]]]],
      '๊': ['thai_tones', [[[36, 26], [43, 32], [49, 24], [55, 32], [60, 20]]]],
      '๋': ['thai_tones', [[[38, 26], [58, 26]], [[48, 16], [48, 34]]]],
      '์': ['thai_tones', [[[42, 32], [38, 29], [42, 25], [46, 29], [52, 22], [56, 15]]]],
      'H': ['latin_uppercase', [[[32, 34], [32, 88]], [[62, 34], [62, 88]], [[32, 60], [62, 60]]]],
      'e': ['latin_lowercase', [[[36, 70], [60, 68], [58, 56], [44, 54], [35, 66], [38, 84], [58, 84]]]],
      'l': ['latin_lowercase', [[[48, 34], [48, 86]]]],
      'o': ['latin_lowercase', [[[48, 54], [35, 62], [36, 82], [49, 86], [61, 78], [60, 60], [48, 54]]]],
      'a': ['latin_lowercase', [[[58, 58], [44, 55], [35, 68], [38, 84], [52, 84], [59, 68], [60, 86]]]],
      'i': ['latin_lowercase', [[[48, 56], [48, 86]], [[48, 42], [48, 44]]]],
      'n': ['latin_lowercase', [[[36, 56], [36, 86]], [[36, 66], [48, 55], [60, 62], [60, 86]]]],
      's': ['latin_lowercase', [[[58, 58], [44, 54], [37, 62], [58, 74], [52, 86], [36, 82]]]],
      't': ['latin_lowercase', [[[48, 38], [48, 84], [56, 86]], [[37, 56], [59, 56]]]],
      'u': ['latin_lowercase', [[[36, 56], [37, 82], [50, 86], [60, 76], [60, 56]]]]
    };

    const glyphs = {};
    Object.entries(rawGlyphs).forEach(([ch, [cat, polys]]) => {
      const spec = CHARACTER_SET.find(item => item.char === ch);
      const g = makeStarterGlyph(ch, spec ? spec.category : cat, polys);
      glyphs[g.codepoint] = g;
    });
    CHARACTER_SET.forEach(spec => {
      if (glyphs[spec.codepoint]) return;
      const paths = LATIN_UPPERCASE_STARTER_PATHS[spec.char]
        || LATIN_LOWERCASE_STARTER_PATHS[spec.char]
        || DIGIT_STARTER_PATHS[spec.char]
        || SYMBOL_STARTER_PATHS[spec.char]
        || THAI_STARTER_PATHS[spec.char];
      if (!paths) throw new Error(`Missing starter glyph template for ${spec.char}`);
      glyphs[spec.codepoint] = makeStarterGlyph(spec.char, spec.category, paths);
    });

    return {
      id: 'proj_starter_01',
      name: 'ลายมือตัวอย่าง (Starter)',
      familyName: 'HandScriptStarter',
      strokeWidth: 3.2,
      glyphs,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z'
    };
  }

  function createEmptyProject(name, familyName) {
    const now = new Date().toISOString();
    return {
      id: 'proj_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      name,
      familyName,
      strokeWidth: 3.2,
      glyphs: {},
      createdAt: now,
      updatedAt: now
    };
  }

  const starter = createStarterProject();
  const state = {
    lang: 'th',
    tab: 'preview',
    category: 'thai_consonants',
    filterMode: 'all',
    selectedCp: 0x0E01,
    inputMode: 'finger_drawing',
    smoothing: 0.45,
    cellWidth: 96,
    showCenterGuide: true,
    showGhostChar: true,
    guides: { ascender: 0.14, capHeight: 0.28, xHeight: 0.44, baseline: 0.74, descender: 0.92 },
    paperStyle: 'ruled',
    previewSize: 30,
    previewLineHeight: 1.85,
    previewSpacing: 1,
    previewTextColor: '#1D1D1F',
    previewHighlightColor: '#FEF08A',
    previewText: [
      'สวัสดีทุกคน นี่คือตัวอย่างเว็บจำลองลายมือ ==บ่าบีมเอาดี Studio==',
      'ลองแก้ข้อความนี้ หรือไปวาดตัวอักษรเพิ่มในสตูดิโอได้เลย!',
      '- รองรับการสุ่มลายมือไม่ให้ตัวเดิมอยู่ใกล้กัน',
      '- จัดวางสระบนและวรรณยุกต์ไทย เช่น กิน ข้าว น้ำ ป่า ฝุ่น',
      '1. วาดหลายแบบต่อหนึ่งตัวอักษรได้',
      '2. ส่งออกเป็นไฟล์ภาพ PNG หรือสำรองข้อมูล .JSON'
    ].join('\n'),
    variation: {
      seed: 20261210,
      intensity: 50,
      sizeVariation: 12,
      slantAngle: 0,
      charSpacing: 14,
      wordSpacing: 16
    },
    projects: [starter],
    activeProjectId: starter.id,
    mixProjectIds: [],
    documentMeta: null,
    annotateBoxes: [
      {
        id: 'tb_init_1',
        page: 1,
        xRatio: 0.1,
        yRatio: 0.12,
        wRatio: 0.56,
        text: 'กล่องข้อความลายมือที่ 1\nลองลากย้าย หรือนำเข้าไฟล์ PNG / JPG ด้านบน',
        fontSize: 28,
        color: '#1D1D1F',
        highlightColor: '#FEF08A'
      }
    ],
    selectedBoxId: 'tb_init_1',
    annotateInk: []
  };

  const workspaceState = {
    canvasTool: 'select',
    canvasZoom: 1,
    activePage: 1,
    chatHistory: [],
    chatAttachment: null,
    aiDocked: null,
    aiPosition: null
  };
  let isAiLoading = false;

  // Runtime state for imported PNG/JPG document pages
  let annotateDoc = { name: '', kind: 'blank', pages: [] }; // pages: [{ width, height, canvas }]
  let isPlacingBoxMode = false;
  let pendingDocumentMeta = null;
  let pendingDocumentDeletion = null;
  let cacheTimestampOverride = null;
  const defaultStateSnapshot = JSON.parse(JSON.stringify(state));

  function createWorkspaceSnapshot() {
    return {
      annotateBoxes: JSON.parse(JSON.stringify(state.annotateBoxes || [])),
      annotateInk: JSON.parse(JSON.stringify(state.annotateInk || [])),
      pages: (annotateDoc.pages || []).map(page => ({
        width: page.width,
        height: page.height,
        canvas: page.canvas || null
      })),
      document: {
        name: annotateDoc.name || '',
        kind: annotateDoc.kind || 'blank',
        sourceBlob: annotateDoc.sourceBlob || null
      },
      documentMeta: state.documentMeta ? JSON.parse(JSON.stringify(state.documentMeta)) : null,
      activePage: workspaceState.activePage
    };
  }

  async function restoreWorkspaceSnapshot(snapshot) {
    if (!snapshot) return;
    state.annotateBoxes = JSON.parse(JSON.stringify(snapshot.annotateBoxes || []));
    state.annotateInk = JSON.parse(JSON.stringify(snapshot.annotateInk || []));
    annotateDoc = {
      name: snapshot.document?.name || '',
      kind: snapshot.document?.kind || 'blank',
      sourceBlob: snapshot.document?.sourceBlob || null,
      pages: (snapshot.pages || []).map(page => ({
        width: page.width || A4_PAGE.width,
        height: page.height || A4_PAGE.height,
        canvas: page.canvas || null
      }))
    };
    if (!annotateDoc.pages.length) {
      annotateDoc = { name: '', kind: 'blank', pages: [], sourceBlob: null };
    }
    state.documentMeta = snapshot.documentMeta ? JSON.parse(JSON.stringify(snapshot.documentMeta)) : null;
    workspaceState.activePage = Math.max(1, snapshot.activePage || 1);
    state.selectedBoxId = null;
    saveState(true);
    renderAllPreservingScroll();
    try {
      if (annotateDoc.sourceBlob) {
        await saveAnnotateFileToIDB({
          blob: annotateDoc.sourceBlob,
          name: annotateDoc.name,
          kind: annotateDoc.kind
        });
      } else {
        await saveAnnotateFileToIDB(null);
      }
    } catch (error) {
      console.error('Could not restore the document snapshot in IndexedDB:', error);
      setStorageStatus('error');
    }
  }

  function updateHistoryButtons() {
    const undo = document.getElementById('dockUndoBtn');
    const redo = document.getElementById('dockRedoBtn');
    if (undo) undo.disabled = !canvasHistory.canUndo();
    if (redo) redo.disabled = !canvasHistory.canRedo();
  }

  const canvasHistory = new CanvasHistory(createWorkspaceSnapshot, restoreWorkspaceSnapshot, updateHistoryButtons);
  const pushHistorySnapshot = snapshot => canvasHistory.push(snapshot);
  const recordBeforeCanvasChange = () => canvasHistory.push(createWorkspaceSnapshot(), true);
  const beginHistoryTransaction = () => canvasHistory.begin();
  const commitHistoryTransaction = () => canvasHistory.commit();
  const undoWorkspace = () => canvasHistory.undo();
  const redoWorkspace = () => canvasHistory.redo();

  // --- Local persistence ---
  let toastTimer = null;
  function showToast(msg) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 2600);
  }

  function reportStartupError(context, error) {
    console.error(context, error);
    const detail = error instanceof Error ? error.message : String(error);
    try {
      showToast(`เกิดข้อผิดพลาดบางส่วน: ${detail}`);
    } catch {}
  }

  function addSafeListener(target, type, listener, options) {
    if (!target || typeof target.addEventListener !== 'function') return;
    target.addEventListener(type, async (event) => {
      try {
        return await listener(event);
      } catch (error) {
        reportStartupError(`Event handler failed (${type})`, error);
      }
    }, options);
  }

  // --- Gemini integration ---
  function getGeminiApiKey() {
    try {
      return (localStorage.getItem(GEMINI_API_KEY_STORAGE) || '').trim();
    } catch {
      return '';
    }
  }

  function setGeminiApiKey(value) {
    const key = String(value || '').trim();
    if (!key) {
      localStorage.removeItem(GEMINI_API_KEY_STORAGE);
      return;
    }
    localStorage.setItem(GEMINI_API_KEY_STORAGE, key);
  }

  function maskApiKey(key) {
    if (!key) return '';
    if (key.length <= 8) return '••••••••';
    return `${key.slice(0, 4)}••••••••${key.slice(-4)}`;
  }

  function updateGeminiStatus() {
    const connected = Boolean(getGeminiApiKey());
    const statusText = document.getElementById('geminiStatusText');
    const statusDot = document.getElementById('geminiStatusDot');
    if (statusText) {
      statusText.textContent = connected
        ? `เชื่อมต่อแล้ว · ${maskApiKey(getGeminiApiKey())}`
        : 'ยังไม่ตั้งค่า Key';
    }
    if (statusDot) statusDot.classList.toggle('is-connected', connected);
  }

  function geminiErrorMessage(status, detail = '') {
    if (status === 400) return `คำขอไม่ถูกต้องหรือ Key ไม่ถูกต้อง${detail ? `: ${detail}` : ''}`;
    if (status === 403) return 'API Key ไม่ได้รับอนุญาตหรือถูกปิดใช้งาน';
    if (status === 429) return 'คำขอเกินโควตา กรุณารอสักครู่แล้วลองใหม่';
    if (status >= 500) return 'บริการ Gemini ไม่พร้อมใช้งานชั่วคราว';
    return detail || 'ไม่สามารถเชื่อมต่อ Gemini ได้';
  }

  async function generateGeminiContent({ prompt, attachment = null, history = [], pdf = null, apiKey = getGeminiApiKey() }) {
    if (!apiKey) throw new Error('กรุณาตั้งค่า Gemini API Key ก่อนใช้งาน');

    const contents = history
      .filter(turn => turn && (turn.role === 'user' || turn.role === 'assistant'))
      .slice(-10)
      .map(turn => ({
        role: turn.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: String(turn.text || '') }]
      }));
    const inlineDataParts = [];
    const inlineAttachment = attachment || pdf;
    if (inlineAttachment) {
      const mimeType = inlineAttachment.mimeType;
      const base64 = inlineAttachment.base64;
      if (!['application/pdf', 'image/png', 'image/jpeg'].includes(mimeType) || !base64) {
        throw new Error('ไฟล์แนบไม่ถูกต้อง กรุณาเลือก PDF, PNG หรือ JPG/JPEG ใหม่');
      }
      inlineDataParts.push({
        inlineData: {
          mimeType,
          data: base64
        }
      });
    }
    const parts = [{ text: String(prompt || '') }, ...inlineDataParts];

    let response;
    try {
      response = await fetch(GEMINI_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey
        },
        body: JSON.stringify({
          contents: [...contents, { role: 'user', parts }],
          generationConfig: {
            temperature: 0.35,
            maxOutputTokens: 4096
          }
        })
      });
    } catch {
      throw new Error('เชื่อมต่อเครือข่ายไม่สำเร็จ กรุณาตรวจสอบอินเทอร์เน็ต');
    }

    let payload = {};
    try {
      payload = await response.json();
    } catch {
      payload = {};
    }

    if (!response.ok) {
      const detail = payload?.error?.message || '';
      throw new Error(geminiErrorMessage(response.status, detail));
    }

    const text = payload?.candidates
      ?.find(candidate => Array.isArray(candidate?.content?.parts))
      ?.content?.parts
      ?.filter(part => typeof part?.text === 'string')
      .map(part => part.text)
      .join('')
      .trim();
    if (!text) throw new Error('Gemini ไม่ได้ส่งข้อความกลับมา กรุณาลองใหม่');
    return text;
  }

  function buildGeminiPrompt(mode, instruction, sourceText) {
    const base = [
      'คุณคือผู้ช่วยเขียนภาษาไทยสำหรับแอปเขียนลายมือ',
      'ตอบเฉพาะเนื้อหาที่ผู้ใช้ต้องการ ห้ามเพิ่มคำอธิบายหรือ markdown ที่ไม่จำเป็น',
      'จัดบรรทัดให้เหมาะกับตัวแก้ไขข้อความ: ใช้ "- " สำหรับรายการหรือ "1. " สำหรับลำดับ',
      'ห่อคำสำคัญด้วย ==...== เพื่อไฮไลต์ แต่ไม่ต้องห่อทุกคำ',
      'รักษาความหมายและภาษาเดิมของข้อความ หากผู้ใช้ไม่ได้ระบุภาษาอื่น',
      'ห้ามใช้หัวข้อที่เป็น markdown เช่น ### หรือ **'
    ];

    if (mode === 'summarize') {
      base.push('หน้าที่: สรุปข้อความให้ชัดเจน อ่านง่าย และเป็นข้อ ๆ');
    } else if (mode === 'rewrite') {
      base.push('หน้าที่: แต่งหรือเขียนใหม่ตามคำสั่ง โดยรักษาใจความสำคัญ');
    } else {
      base.push('หน้าที่: วิเคราะห์เอกสาร PDF หรือรูปภาพ PNG/JPG ตอบคำถามหรือสรุปข้อมูลตามคำสั่ง');
    }

    base.push(`คำสั่งผู้ใช้: ${instruction || 'สรุปใจความสำคัญ'}`);
    if (sourceText) base.push(`ข้อความ/เนื้อหาอ้างอิง:\n${sourceText}`);
    return base.join('\n');
  }

  function fileToBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const base64 = String(reader.result || '').split(',')[1];
        if (!base64) {
          reject(new Error(`อ่านไฟล์ "${file.name}" ไม่สำเร็จ`));
          return;
        }
        resolve(base64);
      };
      reader.onerror = () => reject(new Error(`อ่านไฟล์ "${file.name}" ไม่สำเร็จ`));
      reader.onabort = () => reject(new Error(`การอ่านไฟล์ "${file.name}" ถูกยกเลิก`));
      reader.readAsDataURL(file);
    });
  }

  function getAttachmentMimeType(file) {
    const name = file.name.toLowerCase();
    if (file.type === 'application/pdf' || /\.pdf$/i.test(name)) return 'application/pdf';
    if (file.type === 'image/png' || /\.png$/i.test(name)) return 'image/png';
    if (file.type === 'image/jpeg' || /\.(jpe?g)$/i.test(name)) return 'image/jpeg';
    return null;
  }

  function formatFileSize(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  let storageWarningShown = false;
  let currentStorageStatus = 'loading';
  let saveTimer = null;
  let persistQueue = Promise.resolve();

  function setStorageStatus(status) {
    currentStorageStatus = status;
    const el = document.getElementById('sidebarStorageStatus');
    const topEl = document.getElementById('topStorageStatus');
    const labels = {
      loading: state.lang === 'th' ? 'กำลังโหลดข้อมูล...' : 'Loading storage...',
      saving: state.lang === 'th' ? 'กำลังบันทึก...' : 'Saving...',
      indexeddb: state.lang === 'th' ? 'จัดเก็บใน IndexedDB แล้ว' : 'Saved to IndexedDB',
      local: state.lang === 'th' ? 'สำรองใน localStorage' : 'Using localStorage fallback',
      error: state.lang === 'th' ? 'บันทึกข้อมูลไม่สำเร็จ' : 'Storage save failed'
    };
    const label = labels[status] || labels.error;
    if (el) {
      el.textContent = label;
      el.classList.remove('text-[#8E8E93]', 'text-emerald-600', 'text-amber-600', 'text-red-600');
      el.classList.add(status === 'indexeddb' ? 'text-emerald-600' : status === 'local' ? 'text-amber-600' : status === 'error' ? 'text-red-600' : 'text-[#8E8E93]');
    }
    if (topEl) {
      topEl.textContent = status === 'indexeddb' ? 'IndexedDB' : status === 'local' ? 'localStorage' : label;
      topEl.classList.toggle('is-error', status === 'error');
    }
  }

  function getUserStorageKeys() {
    return { dbName: DB_NAME, localKey: LS_KEY };
  }

  function openProtoDB(dbName = getUserStorageKeys().dbName) {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) return reject(new Error('IndexedDB unavailable'));
      const req = indexedDB.open(dbName, DB_VER);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function createStateSnapshot(includePendingDocument = true) {
    return {
      meta: {
      key: 'settings',
      lang: 'th',
      tab: state.tab,
      category: state.category,
      inputMode: state.inputMode,
      smoothing: state.smoothing,
      cellWidth: state.cellWidth,
      showCenterGuide: state.showCenterGuide,
      showGhostChar: state.showGhostChar,
      paperStyle: state.paperStyle,
      previewSize: state.previewSize,
      previewLineHeight: state.previewLineHeight,
      previewSpacing: state.previewSpacing,
      previewTextColor: state.previewTextColor,
      previewHighlightColor: state.previewHighlightColor,
      previewText: state.previewText,
      variation: state.variation,
      activeProjectId: state.activeProjectId,
      mixProjectIds: state.mixProjectIds,
      documentMeta: state.documentMeta,
      pendingDocumentMeta: includePendingDocument ? pendingDocumentMeta : null,
      pendingDocumentDeletion: includePendingDocument ? pendingDocumentDeletion : null,
      cacheUpdatedAt: cacheTimestampOverride || new Date().toISOString(),
      annotateBoxes: state.annotateBoxes,
      annotateInk: state.annotateInk,
      selectedBoxId: state.selectedBoxId
      },
      projects: state.projects
    };
  }

  async function persistLocalSnapshot(snapshot) {
    const { dbName, localKey } = getUserStorageKeys();
    let localSaved = false;
    let localError = null;
    try {
      localStorage.setItem(localKey, JSON.stringify(snapshot));
      localSaved = true;
    } catch (error) {
      localError = error;
    }

    try {
      const db = await openProtoDB(dbName);
      await new Promise((resolve, reject) => {
        const tx = db.transaction(['projects', 'meta'], 'readwrite');
        const pStore = tx.objectStore('projects');
        pStore.clear();
        snapshot.projects.forEach(p => pStore.put(p));
        tx.objectStore('meta').put(snapshot.meta);
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed'));
        tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
      });
      storageWarningShown = false;
      return true;
    } catch (error) {
      if (localSaved) {
        console.warn('IndexedDB save failed; data was saved to localStorage:', error);
        if (!storageWarningShown) {
          showToast(state.lang === 'th' ? 'IndexedDB ใช้งานไม่ได้ จึงบันทึกสำรองใน localStorage' : 'IndexedDB is unavailable; saved using localStorage instead');
          storageWarningShown = true;
        }
      } else {
        const detail = error instanceof Error ? error.message : String(error);
        const localDetail = localError instanceof Error ? localError.message : String(localError);
        console.error('Unable to persist application data:', { indexedDBError: error, localStorageError: localError });
        showToast(state.lang === 'th'
          ? `บันทึกไม่สำเร็จ: ${detail}; localStorage: ${localDetail}`
          : `Save failed: ${detail}; localStorage: ${localDetail}`);
        throw error;
      }
    }
    return false;
  }

  async function persistNow() {
    setStorageStatus('saving');
    const snapshot = createStateSnapshot();
    const localResult = await persistLocalSnapshot(snapshot);
    setStorageStatus(localResult ? 'indexeddb' : 'local');
  }

  function saveState(immediate = false) {
    clearTimeout(saveTimer);
    cacheTimestampOverride = null;
    const queuePersistence = () => {
      persistQueue = persistQueue.then(() => persistNow()).catch(error => {
        setStorageStatus('error');
        console.error('Unexpected persistence failure:', error);
        const detail = error instanceof Error ? error.message : String(error);
        showToast(state.lang === 'th' ? `บันทึกข้อมูลไม่สำเร็จ: ${detail}` : `Unexpected save failure: ${detail}`);
      });
      return persistQueue;
    };
    if (immediate) queuePersistence();
    else saveTimer = setTimeout(queuePersistence, 350);
    return persistQueue;
  }

  async function readPersistedSnapshot(dbName, localKey) {
    let loaded = null;
    let loadedFrom = null;
    let databaseAvailable = false;
    let localStorageAvailable = false;
    let databaseError = null;
    let localStorageError = null;
    setStorageStatus('loading');
    try {
      const db = await openProtoDB(dbName);
      databaseAvailable = true;
      loaded = await new Promise((resolve, reject) => {
        const tx = db.transaction(['projects', 'meta'], 'readonly');
        const pReq = tx.objectStore('projects').getAll();
        const mReq = tx.objectStore('meta').get('settings');
        tx.oncomplete = () => resolve({ projects: pReq.result || [], meta: mReq.result || null });
        tx.onerror = () => reject(tx.error || new Error('IndexedDB read failed'));
        tx.onabort = () => reject(tx.error || new Error('IndexedDB read aborted'));
      });
      if (loaded.projects.length > 0) loadedFrom = 'indexeddb';
    } catch (error) {
      databaseError = error;
    }

    if (!loaded || !loaded.projects || loaded.projects.length === 0) {
      try {
        const raw = localStorage.getItem(localKey);
        localStorageAvailable = true;
        if (raw) {
          loaded = JSON.parse(raw);
          loadedFrom = 'local';
        }
      } catch (error) {
        localStorageError = error;
      }
    }

    return { loaded, loadedFrom, databaseAvailable, localStorageAvailable, databaseError, localStorageError };
  }

  function applyLoadedState(loaded) {
    if (loaded && loaded.meta) {
      Object.assign(state, {
        lang: 'th',
        tab: loaded.meta.tab || state.tab,
        category: loaded.meta.category === 'latin_digits' ? 'latin_uppercase' : (loaded.meta.category || state.category),
        inputMode: loaded.meta.inputMode || state.inputMode,
        smoothing: typeof loaded.meta.smoothing === 'number' ? loaded.meta.smoothing : state.smoothing,
        cellWidth: typeof loaded.meta.cellWidth === 'number' ? loaded.meta.cellWidth : state.cellWidth,
        showCenterGuide: loaded.meta.showCenterGuide !== undefined ? loaded.meta.showCenterGuide : state.showCenterGuide,
        showGhostChar: loaded.meta.showGhostChar !== undefined ? loaded.meta.showGhostChar : state.showGhostChar,
        paperStyle: loaded.meta.paperStyle || state.paperStyle,
        previewSize: typeof loaded.meta.previewSize === 'number' ? loaded.meta.previewSize : state.previewSize,
        previewLineHeight: typeof loaded.meta.previewLineHeight === 'number' ? loaded.meta.previewLineHeight : state.previewLineHeight,
        previewSpacing: typeof loaded.meta.previewSpacing === 'number' ? loaded.meta.previewSpacing : state.previewSpacing,
        previewTextColor: loaded.meta.previewTextColor || state.previewTextColor,
        previewHighlightColor: loaded.meta.previewHighlightColor || state.previewHighlightColor,
        previewText: typeof loaded.meta.previewText === 'string' ? loaded.meta.previewText : state.previewText,
        variation: { ...state.variation, ...(loaded.meta.variation || {}) },
        activeProjectId: Object.prototype.hasOwnProperty.call(loaded.meta, 'activeProjectId')
          ? loaded.meta.activeProjectId
          : state.activeProjectId,
        mixProjectIds: Array.isArray(loaded.meta.mixProjectIds) ? loaded.meta.mixProjectIds : [],
        documentMeta: loaded.meta.documentMeta && typeof loaded.meta.documentMeta === 'object'
          ? loaded.meta.documentMeta
          : null,
        annotateBoxes: Array.isArray(loaded.meta.annotateBoxes) ? loaded.meta.annotateBoxes : state.annotateBoxes,
        annotateInk: Array.isArray(loaded.meta.annotateInk) ? loaded.meta.annotateInk : state.annotateInk,
        selectedBoxId: loaded.meta.selectedBoxId !== undefined ? loaded.meta.selectedBoxId : state.selectedBoxId
      });
      pendingDocumentMeta = loaded.meta.pendingDocumentMeta && typeof loaded.meta.pendingDocumentMeta === 'object'
        ? loaded.meta.pendingDocumentMeta
        : null;
      pendingDocumentDeletion = typeof loaded.meta.pendingDocumentDeletion === 'string'
        ? loaded.meta.pendingDocumentDeletion
        : null;
    }
    if (loaded && Array.isArray(loaded.projects) && loaded.projects.length > 0) {
      state.projects = loaded.projects;
      if (state.activeProjectId && !state.projects.some(p => p.id === state.activeProjectId)) {
        state.activeProjectId = state.projects[0].id;
      }
      const savedStarter = state.projects.find(project => project.id === starter.id);
      if (savedStarter) {
        const savedGlyphs = savedStarter.glyphs || {};
        const mergedGlyphs = { ...starter.glyphs, ...savedGlyphs };
        CHARACTER_SET.forEach(spec => {
          if (!getValidInstances(savedGlyphs[spec.codepoint]).length) {
            mergedGlyphs[spec.codepoint] = starter.glyphs[spec.codepoint];
          }
        });
        savedStarter.glyphs = mergedGlyphs;
      }
    }
  }

  async function restoreState() {
    const { dbName, localKey } = getUserStorageKeys();
    const result = await readPersistedSnapshot(dbName, localKey);
    const { loaded, loadedFrom, databaseAvailable, localStorageAvailable, databaseError, localStorageError } = result;
    applyLoadedState(loaded);
    await restoreAnnotateFileFromIDB(true);
    if (loadedFrom) {
      setStorageStatus(loadedFrom);
      if (loadedFrom === 'local' && !storageWarningShown) {
        showToast(state.lang === 'th' ? 'กู้คืนข้อมูลจาก localStorage สำรอง' : 'Restored data from the localStorage backup');
        storageWarningShown = true;
      }
    } else if (databaseAvailable) {
      setStorageStatus('indexeddb');
    } else if (databaseError && localStorageAvailable) {
      setStorageStatus('local');
      if (!storageWarningShown) {
        showToast(state.lang === 'th' ? 'IndexedDB ใช้งานไม่ได้ กำลังใช้ localStorage สำรอง' : 'IndexedDB is unavailable; using localStorage as a fallback');
        storageWarningShown = true;
      }
    } else if (localStorageError || databaseError) {
      setStorageStatus('error');
      const error = databaseError || localStorageError;
      const detail = error instanceof Error ? error.message : String(error);
      console.error('Unable to read persisted application data:', { indexedDBError: databaseError, localStorageError });
      showToast(state.lang === 'th' ? `ไม่สามารถอ่านข้อมูลที่บันทึกไว้: ${detail}` : `Could not read saved data: ${detail}`);
    } else {
      setStorageStatus('local');
    }
  }

  function readAnnotateFileFromIDB(dbName = getUserStorageKeys().dbName) {
    return openProtoDB(dbName).then(db => new Promise((resolve) => {
      const tx = db.transaction(['meta'], 'readonly');
      const req = tx.objectStore('meta').get('annotate_file');
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    }));
  }

  function saveAnnotateFileToIDB(fileInfo) {
    return openProtoDB().then(db => new Promise((resolve, reject) => {
      const tx = db.transaction(['meta'], 'readwrite');
      if (!fileInfo) tx.objectStore('meta').delete('annotate_file');
      else tx.objectStore('meta').put({ key: 'annotate_file', ...fileInfo });
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error || new Error('IndexedDB document save failed'));
      tx.onabort = () => reject(tx.error || new Error('IndexedDB document save aborted'));
    }));
  }

  async function restoreAnnotateFileFromIDB(allowLocalDocument = true) {
    try {
      const rec = await readAnnotateFileFromIDB();
      if (allowLocalDocument && rec && rec.blob) {
        await loadAnnotateFileBlob(rec.blob, rec.name || 'document', rec.kind || 'image', false);
      }
    } catch (error) {
      console.error('Could not restore the imported document:', error);
      setStorageStatus('error');
      try {
        await saveAnnotateFileToIDB(null);
      } catch (clearError) {
        console.error('Could not clear the invalid stored document:', clearError);
      }
    }
  }

  function resetStateToDefaults() {
    Object.assign(state, JSON.parse(JSON.stringify(defaultStateSnapshot)));
    annotateDoc = { name: '', kind: 'blank', pages: [] };
    pendingDocumentMeta = null;
    pendingDocumentDeletion = null;
    cacheTimestampOverride = null;
  }

  function getActiveProject() {
    return state.projects.find(p => p.id === state.activeProjectId) || state.projects[0];
  }

  function getFontSelectionLabel() {
    if (state.activeProjectId) return getActiveProject().name;
    return state.lang === 'th' ? 'สุ่มฟอนต์' : 'Random fonts';
  }

  function getAvailableGlyphCount() {
    const codepoints = new Set();
    getSourceProjects().forEach(project => {
      Object.entries(project.glyphs || {}).forEach(([cp, glyph]) => {
        if (getValidInstances(glyph).length > 0) codepoints.add(cp);
      });
    });
    return codepoints.size;
  }

  function getValidInstances(glyph) {
    if (!glyph) return [];
    if (Array.isArray(glyph.instances) && glyph.instances.length > 0) {
      const valid = glyph.instances.filter(it => it && Array.isArray(it.strokes) && it.strokes.length > 0);
      if (valid.length > 0) return valid;
    }
    if (Array.isArray(glyph.strokes) && glyph.strokes.length > 0) {
      return [{ id: 'primary_' + glyph.codepoint, strokes: glyph.strokes }];
    }
    return [];
  }

  // --- Smooth Quadratic Midpoint Bezier Rendering ---
  function drawSmoothStroke(ctx, stroke, scale = 1, offsetX = 0, offsetY = 0, inkColor = '#1D1D1F') {
    const pts = stroke.points;
    if (!pts || pts.length === 0) return;
    ctx.strokeStyle = inkColor;
    ctx.fillStyle = inkColor;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (pts.length === 1) {
      const p = pts[0];
      const r = Math.max(1, stroke.width * scale * 0.5 * (0.65 + 0.7 * (p.pressure ?? 0.5)));
      ctx.beginPath();
      ctx.arc(offsetX + p.x * scale, offsetY + p.y * scale, r, 0, Math.PI * 2);
      ctx.fill();
      return;
    }

    if (pts.length === 2) {
      const p0 = pts[0], p1 = pts[1];
      const pr = ((p0.pressure ?? 0.5) + (p1.pressure ?? 0.5)) / 2;
      ctx.lineWidth = Math.max(1.1, stroke.width * scale * (0.65 + 0.7 * pr));
      ctx.beginPath();
      ctx.moveTo(offsetX + p0.x * scale, offsetY + p0.y * scale);
      ctx.lineTo(offsetX + p1.x * scale, offsetY + p1.y * scale);
      ctx.stroke();
      return;
    }

    let prevMidX = offsetX + ((pts[0].x + pts[1].x) * 0.5) * scale;
    let prevMidY = offsetY + ((pts[0].y + pts[1].y) * 0.5) * scale;
    ctx.lineWidth = Math.max(1.1, stroke.width * scale * (0.65 + 0.7 * (pts[0].pressure ?? 0.5)));
    ctx.beginPath();
    ctx.moveTo(offsetX + pts[0].x * scale, offsetY + pts[0].y * scale);
    ctx.lineTo(prevMidX, prevMidY);
    ctx.stroke();

    for (let i = 1; i < pts.length - 1; i++) {
      const curr = pts[i], next = pts[i + 1];
      const midX = offsetX + ((curr.x + next.x) * 0.5) * scale;
      const midY = offsetY + ((curr.y + next.y) * 0.5) * scale;
      ctx.lineWidth = Math.max(1.1, stroke.width * scale * (0.65 + 0.7 * (curr.pressure ?? 0.5)));
      ctx.beginPath();
      ctx.moveTo(prevMidX, prevMidY);
      ctx.quadraticCurveTo(offsetX + curr.x * scale, offsetY + curr.y * scale, midX, midY);
      ctx.stroke();
      prevMidX = midX;
      prevMidY = midY;
    }

    const last = pts[pts.length - 1];
    ctx.lineWidth = Math.max(1.1, stroke.width * scale * (0.65 + 0.7 * (last.pressure ?? 0.5)));
    ctx.beginPath();
    ctx.moveTo(prevMidX, prevMidY);
    ctx.lineTo(offsetX + last.x * scale, offsetY + last.y * scale);
    ctx.stroke();
  }

  // --- Thai Upper-Mark Placement Helpers ---
  function thaiMarkNoise(seed, n, axis) {
    const v = Math.sin((Number(seed) || 1) * 12.9898 + n * 78.233 + axis * 37.719) * 43758.5453;
    return (v - Math.floor(v)) * 2 - 1;
  }

  function measureThaiBaseAnchors(strokes, cp, x, y, minX, maxX, chCanvas, scale, guides) {
    const headZoneTop = guides.xHeight * chCanvas;
    const baselineC = guides.baseline * chCanvas;
    const toX = (cx) => x + (cx - minX) * scale;
    const toY = (cy) => y - (baselineC - cy) * scale;
    const out = {
      inkLeft: x,
      inkRight: x + (maxX - minX) * scale,
      headTopY: toY(headZoneTop),
      inkBottomY: y,
      stemX: x + (maxX - minX) * scale,
      tailLeftX: null,
      belowLeftX: null,
      belowRightX: null
    };
    if (!strokes || !strokes.length || !isFinite(minX)) return out;
    const midX = (minX + maxX) / 2;
    const tailMargin = chCanvas * 0.05;
    let stemC = -Infinity, headC = Infinity, tailC = Infinity, bottomC = -Infinity;
    let belowMinC = Infinity, belowMaxC = -Infinity;
    strokes.forEach(st => st.points.forEach(p => {
      if (p.y > bottomC) bottomC = p.y;
      if (p.y > baselineC + tailMargin) {
        belowMinC = Math.min(belowMinC, p.x);
        belowMaxC = Math.max(belowMaxC, p.x);
      }
      const isTail = THAI_TALL_RIGHT_BASES.has(cp) && p.x > midX && p.y < headZoneTop - tailMargin;
      if (isTail) { if (p.x < tailC) tailC = p.x; return; }
      if (p.y < headC) headC = p.y;
      if (p.y >= headZoneTop - tailMargin && p.y <= baselineC + tailMargin && p.x > stemC) stemC = p.x;
    }));
    if (isFinite(headC)) out.headTopY = toY(headC);
    if (isFinite(bottomC)) out.inkBottomY = toY(bottomC);
    if (isFinite(stemC)) out.stemX = toX(stemC);
    if (isFinite(tailC)) out.tailLeftX = toX(tailC);
    if (isFinite(belowMinC)) out.belowLeftX = toX(belowMinC);
    if (isFinite(belowMaxC)) out.belowRightX = toX(belowMaxC);
    return out;
  }

  function placeThaiMarkX(base, markCp, markW, em, level2) {
    const right = (r) => r - markW / 2;
    const tallRightLimit = () => {
      const tail = base.tailLeftX != null ? base.tailLeftX : base.inkLeft + (base.inkRight - base.inkLeft) * 0.75;
      return tail - em * THAI_MARK.tailGap;
    };
    if (level2 && base.upperRightX != null) {
      let r = base.upperRightX + em * THAI_MARK.overhangLevel2;
      if (THAI_TALL_RIGHT_BASES.has(base.cp)) r = Math.min(r, tallRightLimit());
      else if (!THAI_CENTER_RATIO_BASES.has(base.cp)) r = Math.min(r, base.stemX + em * THAI_MARK.overhangLevel2);
      return right(r);
    }
    if (THAI_TALL_RIGHT_BASES.has(base.cp)) return right(tallRightLimit());
    const ratio = THAI_CENTER_RATIO_BASES.get(base.cp);
    if (ratio != null) {
      const c = base.inkLeft + (base.inkRight - base.inkLeft) * ratio;
      if (THAI_NARROW_TONES.has(markCp) || !(base.cp === 0x0E2D || base.cp === 0x0E2E)) return c;
      return Math.min(c, right(base.stemX + em * THAI_MARK.overhangLevel1));
    }
    if (THAI_NARROW_TONES.has(markCp)) return base.stemX;
    return right(base.stemX + em * THAI_MARK.overhangLevel1);
  }

  function placeThaiMarkBottom(refTopY, gapEm, markH, em, ceilingY) {
    let bottom = refTopY - em * gapEm;
    const over = ceilingY - (bottom - markH);
    if (over > 0) bottom += Math.min(over, em * Math.max(0, gapEm - THAI_MARK.gapMin));
    return bottom;
  }

  // --- Seeded RNG & Variation Layout Engine ---
  function createSeededRng(seed) {
    let a = (Number(seed) || 1) >>> 0;
    return () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function getSourceProjects() {
    if (!state.activeProjectId) return state.projects;
    const primary = getActiveProject();
    const extras = (state.mixProjectIds || [])
      .map(id => state.projects.find(p => p.id === id))
      .filter(p => p && p.id !== primary.id);
    return [primary, ...extras];
  }

  function collectVariationInstances(cp, sourceProjects) {
    const pool = [];
    for (const p of sourceProjects) {
      const glyph = p && p.glyphs ? p.glyphs[cp] : null;
      if (!glyph) continue;
      const valid = getValidInstances(glyph);
      for (const inst of valid) {
        pool.push({
          ...inst,
          id: `${p.id}::${inst.id}`,
          sourceProjectId: p.id,
          canvasWidth: glyph.canvasWidth || 96,
          canvasHeight: glyph.canvasHeight || 120
        });
      }
    }
    return pool;
  }

  function parseRichLines(rawText) {
    return String(rawText || '').split('\n').map(line => {
      let listType = null;
      let listPrefix = '';
      let content = line;
      const bulletMatch = line.match(/^\s*[-*]\s+(.*)$/);
      const numMatch = line.match(/^\s*(\d+\.)\s+(.*)$/);
      if (bulletMatch) {
        listType = 'bullet';
        listPrefix = '•';
        content = bulletMatch[1];
      } else if (numMatch) {
        listType = 'number';
        listPrefix = numMatch[1];
        content = numMatch[2];
      }
      const segments = [];
      const regex = /==([^=]+)==/g;
      let lastIdx = 0;
      let m;
      while ((m = regex.exec(content)) !== null) {
        if (m.index > lastIdx) segments.push({ text: content.slice(lastIdx, m.index), highlighted: false });
        segments.push({ text: m[1], highlighted: true });
        lastIdx = regex.lastIndex;
      }
      if (lastIdx < content.length) segments.push({ text: content.slice(lastIdx), highlighted: false });
      if (segments.length === 0) segments.push({ text: '', highlighted: false });
      return { listType, listPrefix, segments };
    });
  }

  function computePreviewLayout(rawText, maxWidth, fontSize, lineHeight, spacing, measureCtx, layoutOpts = {}) {
    const v = state.variation;
    const rng = createSeededRng(v.seed);
    const guides = state.guides;
    const sourceProjects = getSourceProjects();
    const padX = layoutOpts.padX !== undefined ? layoutOpts.padX : 36;
    const topStartY = layoutOpts.topStartY !== undefined ? layoutOpts.topStartY : (48 + fontSize * 0.85);
    const minHeight = layoutOpts.minHeight !== undefined ? layoutOpts.minHeight : 460;
    const padBottom = layoutOpts.padBottom !== undefined ? layoutOpts.padBottom : 36;
    const lineStep = fontSize * lineHeight;
    const baseTracking = (Number(spacing) || 0) * 0.45;
    const intensity = Math.max(0, Math.min(100, Number(v.intensity) || 0)) / 100;
    const spatialRadius = fontSize * 2.2;
    const sameCharRadius = fontSize * 5.0;
    const placedSpatial = [];

    const pickSpatialInstance = (validInsts, cp, gx, gy, allowRep) => {
      if (!validInsts || validInsts.length === 0) return 0;
      if (validInsts.length === 1 || !allowRep) return 0;
      const forbidden = new Set();
      const forbiddenSame = new Set();
      const nearestDist = new Map();
      for (let idx = placedSpatial.length - 1; idx >= 0; idx--) {
        const pg = placedSpatial[idx];
        const dy = Math.abs(pg.y - gy);
        if (dy > sameCharRadius) continue;
        const dist = Math.hypot(pg.x - gx, dy);
        const fk = pg.key;
        if (dist <= spatialRadius) forbidden.add(fk);
        if (pg.cp === cp && dist <= sameCharRadius) forbiddenSame.add(fk);
        if (!nearestDist.has(fk) || dist < nearestDist.get(fk)) nearestDist.set(fk, dist);
      }
      const tier1 = [];
      const tier2 = [];
      for (let k = 0; k < validInsts.length; k++) {
        const fk = validInsts[k].id;
        if (!forbidden.has(fk) && !forbiddenSame.has(fk)) tier1.push(k);
        if (!forbidden.has(fk)) tier2.push(k);
      }
      if (tier1.length > 0) return tier1[Math.floor(rng() * tier1.length)];
      if (tier2.length > 0) return tier2[Math.floor(rng() * tier2.length)];
      let bestK = 0, bestD = -1;
      for (let k = 0; k < validInsts.length; k++) {
        const d = nearestDist.get(validInsts[k].id) ?? 9999;
        if (d > bestD) { bestD = d; bestK = k; }
      }
      return bestK;
    };

    const items = [];
    const pills = [];
    const richLines = parseRichLines(rawText);
    let baselineY = topStartY;

    const getStrokeWidthBounds = (inst) => {
      let minX = Infinity, maxX = -Infinity;
      if (inst && inst.strokes) {
        inst.strokes.forEach(st => st.points.forEach(p => {
          if (p.x < minX) minX = p.x;
          if (p.x > maxX) maxX = p.x;
        }));
      }
      return { minX, maxX };
    };

    for (const line of richLines) {
      const indentPx = line.listType ? Math.round(fontSize * 0.95) : 0;
      let cursorX = padX + indentPx;
      let activeBase = null;
      let lastAdvanceGap = 0;

      if (line.listType) {
        items.push({
          type: 'fallback',
          char: line.listPrefix,
          x: padX,
          baselineY,
          scaleFactor: 0.9,
          slantDeg: 0,
          isListMarker: true
        });
      }

      const styledChars = [];
      for (const seg of line.segments) {
        for (const ch of Array.from(seg.text || '')) {
          styledChars.push({ ch, highlighted: seg.highlighted });
        }
      }
      const fullLineText = styledChars.map(c => c.ch).join('');
      const tokens = [];
      if (fullLineText.length > 0) {
        if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
          const segm = new Intl.Segmenter('th', { granularity: 'word' });
          let pos = 0;
          for (const part of segm.segment(fullLineText)) {
            const len = Array.from(part.segment).length;
            tokens.push(styledChars.slice(pos, pos + len));
            pos += len;
          }
        } else {
          tokens.push(styledChars);
        }
      }

      const estimateTokW = (tok) => {
        let sum = 0;
        for (const sc of tok) {
          const cp = sc.ch.codePointAt(0);
          if (sc.ch === ' ') { sum += fontSize * 0.36 + baseTracking; continue; }
          if (ABOVE_VOWELS.has(cp) || TONE_MARKS.has(cp) || BELOW_MARKS.has(cp)) continue;
          const insts = collectVariationInstances(cp, sourceProjects);
          const first = insts[0] || null;
          if (first) {
            const { minX, maxX } = getStrokeWidthBounds(first);
            const span = Math.max((first.canvasHeight || 120) * (guides.baseline - guides.ascender), 1);
            const scf = fontSize / span;
            sum += (isFinite(minX) ? Math.max((maxX - minX) * scf, fontSize * 0.18) : fontSize * 0.5) + fontSize * 0.04 + baseTracking;
          } else {
            measureCtx.font = `400 ${Math.round(fontSize)}px "Noto Sans Thai", "Inter", sans-serif`;
            sum += Math.max(measureCtx.measureText(sc.ch).width, fontSize * 0.16) + baseTracking;
          }
        }
        return sum;
      };

      let activePill = null;
      const flushPill = () => {
        if (activePill && cursorX > activePill.x) {
          pills.push({ x: activePill.x, y: activePill.y, width: cursorX - activePill.x });
        }
        activePill = null;
      };

      for (let tIdx = 0; tIdx < tokens.length; tIdx++) {
        const tok = tokens[tIdx];
        const isSpace = tok.length === 1 && tok[0].ch === ' ';
        if (!isSpace && cursorX > padX + indentPx) {
          const tw = estimateTokW(tok);
          if (cursorX + tw > maxWidth - padX && tw <= maxWidth - padX * 2 - indentPx) {
            flushPill();
            cursorX = padX + indentPx;
            baselineY += lineStep;
            activeBase = null;
            lastAdvanceGap = 0;
          }
        }

        for (let i = 0; i < tok.length; i++) {
          const sc = tok[i];
          const ch = sc.ch;
          const cp = ch.codePointAt(0);
          if (sc.highlighted) {
            if (!activePill || activePill.y !== baselineY) activePill = { x: cursorX, y: baselineY };
          } else if (activePill) {
            flushPill();
          }

          if (ch === ' ') {
            const wsPct = Math.max(0, Math.min(50, Number(v.wordSpacing) || 0)) / 100;
            const adv = Math.max(fontSize * 0.14, fontSize * 0.36 + (rng() * 2 - 1) * wsPct * fontSize * 0.36 * intensity + baseTracking);
            cursorX += adv;
            activeBase = null;
            lastAdvanceGap = 0;
            continue;
          }

          const isAbove = ABOVE_VOWELS.has(cp);
          const isTone = TONE_MARKS.has(cp);
          const isBelow = BELOW_MARKS.has(cp);
          const isCombining = isAbove || isTone || isBelow;
          const validInsts = collectVariationInstances(cp, sourceProjects);
          const chosenIdx = pickSpatialInstance(validInsts, cp, cursorX, baselineY, validInsts.length > 1);
          const inst = validInsts[chosenIdx] || null;

          if (isCombining && activeBase && activeBase.isDrawn) {
            let followedBySaraAm = false;
            if (isTone) {
              for (let la = i + 1; la < tok.length; la++) {
                const laCp = tok[la].ch.codePointAt(0);
                if (laCp === 0x0E33) { followedBySaraAm = true; break; }
                if (!ABOVE_VOWELS.has(laCp) && !TONE_MARKS.has(laCp) && !BELOW_MARKS.has(laCp)) break;
              }
            }
            const level2 = isTone && (activeBase.hasUpperMark || followedBySaraAm || activeBase.cp === 0x0E33);
            if (isAbove) activeBase.hasUpperMark = true;

            if (inst && inst.strokes) {
              let mMinX = Infinity, mMaxX = -Infinity, mMinY = Infinity, mMaxY = -Infinity;
              inst.strokes.forEach(st => st.points.forEach(p => {
                if (p.x < mMinX) mMinX = p.x; if (p.x > mMaxX) mMaxX = p.x;
                if (p.y < mMinY) mMinY = p.y; if (p.y > mMaxY) mMaxY = p.y;
              }));
              let markPlacement = null;
              if (isFinite(mMinX) && activeBase.inkRight != null) {
                const em = fontSize * activeBase.scaleFactor;
                const mSpan = Math.max((inst.canvasHeight || 120) * (guides.baseline - guides.ascender), 1);
                const mScale = em / mSpan;
                const markW = (mMaxX - mMinX) * mScale;
                const markH = (mMaxY - mMinY) * mScale;
                let cx;
                let by;
                if (isBelow) {
                  const baseWidth = activeBase.inkRight - activeBase.inkLeft;
                  cx = activeBase.xCenter;
                  if (activeBase.belowLeftX != null && activeBase.belowRightX != null) {
                    const tailCenter = (activeBase.belowLeftX + activeBase.belowRightX) / 2;
                    cx = activeBase.inkLeft + baseWidth * (tailCenter >= activeBase.xCenter ? 0.28 : 0.72);
                  }
                  cx = Math.max(activeBase.inkLeft + markW / 2, Math.min(activeBase.inkRight - markW / 2, cx));
                  by = Math.max(
                    activeBase.baselineY + em * THAI_MARK.gapLevel1 + markH,
                    activeBase.inkBottomY + em * THAI_MARK.gapLevel1 + markH
                  );
                } else {
                  const ceilingY = activeBase.baselineY - em;
                  cx = placeThaiMarkX(activeBase, cp, markW, em, level2 && activeBase.upperRightX != null);
                  by = level2 && activeBase.upperTopY != null
                    ? placeThaiMarkBottom(activeBase.upperTopY, THAI_MARK.gapLevel2, markH, em, ceilingY)
                    : level2
                      ? placeThaiMarkBottom(activeBase.headTopY - em * 0.22, THAI_MARK.gapLevel2, markH, em, ceilingY)
                      : placeThaiMarkBottom(activeBase.headTopY, THAI_MARK.gapLevel1, markH, em, ceilingY);
                }
                const jit = THAI_MARK.jitter * em * intensity;
                if (jit > 0) {
                  const n = activeBase.itemIdx * 7 + (activeBase.markSerial++);
                  cx += thaiMarkNoise(v.seed, n, 1) * jit;
                  by += thaiMarkNoise(v.seed, n, 2) * jit;
                }
                if (THAI_UPPER_VOWELS.has(cp) || cp === 0x0E47) {
                  activeBase.upperRightX = Math.max(activeBase.upperRightX ?? -Infinity, cx + markW / 2);
                }
                activeBase.upperTopY = Math.min(activeBase.upperTopY ?? Infinity, by - markH);
                markPlacement = { centerX: cx, bottomY: by, mMinX, mMaxX, mMinY, mMaxY, mScale };
              }
              items.push({
                type: 'drawn',
                isCombining: true,
                isBelow,
                strokes: inst.strokes,
                canvasHeight: inst.canvasHeight || 120,
                scaleFactor: activeBase.scaleFactor,
                slantDeg: activeBase.slantDeg,
                baselineY: activeBase.baselineY,
                baseCenterX: activeBase.xCenter,
                markPlacement
              });
            }
            continue;
          }

          const sizePct = Math.max(0, Math.min(40, Number(v.sizeVariation) || 0)) / 100;
          const scaleFactor = intensity === 0 ? 1 : Math.max(0.7, Math.min(1.35, 1 + (rng() * 2 - 1) * sizePct * intensity));
          const slantDeg = Math.max(-25, Math.min(25, (Number(v.slantAngle) || 0) + (rng() * 2 - 1) * 3.2 * intensity));
          const baseJitter = intensity === 0 ? 0 : (rng() * 2 - 1) * fontSize * 0.03 * intensity;
          const charSpacePct = Math.max(0, Math.min(50, Number(v.charSpacing) || 0)) / 100;
          const charDelta = intensity === 0 ? 0 : (rng() * 2 - 1) * charSpacePct * fontSize * 0.25 * intensity;

          if (inst && inst.strokes && inst.strokes.length > 0) {
            placedSpatial.push({ x: cursorX, y: baselineY, cp, key: inst.id });
            const chCanvas = inst.canvasHeight || 120;
            const span = Math.max(chCanvas * (guides.baseline - guides.ascender), 1);
            const scale = (fontSize * scaleFactor) / span;
            const { minX, maxX } = getStrokeWidthBounds(inst);
            const glyphW = isFinite(minX) ? Math.max((maxX - minX) * scale, fontSize * 0.18 * scaleFactor) : fontSize * 0.5;
            if (cursorX + glyphW > maxWidth - padX && cursorX > padX + indentPx) {
              flushPill();
              cursorX = padX + indentPx;
              baselineY += lineStep;
              activeBase = null;
              if (sc.highlighted) activePill = { x: cursorX, y: baselineY };
            }
            if (cp === 0x0E33 && activeBase) {
              cursorX = Math.max(activeBase.xStart + fontSize * 0.08, cursorX - lastAdvanceGap - Math.min(glyphW * 0.44, fontSize * 0.30));
            }
            const gy = baselineY + baseJitter;
            const itemIdx = items.length;
            items.push({
              type: 'drawn',
              isCombining: false,
              strokes: inst.strokes,
              canvasHeight: chCanvas,
              minX: isFinite(minX) ? minX : 0,
              x: cursorX,
              baselineY: gy,
              scaleFactor,
              slantDeg
            });
            const anchors = (cp >= 0x0E00 && cp <= 0x0E7F)
              ? measureThaiBaseAnchors(inst.strokes, cp, cursorX, gy, minX, maxX, chCanvas, scale, guides)
              : null;
            activeBase = {
              isDrawn: true,
              cp,
              itemIdx,
              xStart: cursorX,
              xCenter: cursorX + glyphW / 2,
              baselineY: gy,
              scaleFactor,
              slantDeg,
              hasUpperMark: false,
              markSerial: 0,
              upperRightX: null,
              upperTopY: null,
              ...(anchors || {})
            };
            const gap = fontSize * 0.04 + baseTracking + charDelta;
            cursorX += glyphW + gap;
            lastAdvanceGap = gap;
          } else {
            // Fallback character (or combining mark following fallback)
            if (isCombining && activeBase && !activeBase.isDrawn) {
              activeBase.combined += ch;
              continue;
            }
            measureCtx.font = `400 ${Math.round(fontSize * scaleFactor)}px "Noto Sans Thai", "Inter", sans-serif`;
            const glyphW = Math.max(measureCtx.measureText(ch).width, fontSize * 0.16 * scaleFactor);
            if (cursorX + glyphW > maxWidth - padX && cursorX > padX + indentPx) {
              flushPill();
              cursorX = padX + indentPx;
              baselineY += lineStep;
              activeBase = null;
              if (sc.highlighted) activePill = { x: cursorX, y: baselineY };
            }
            const gy = baselineY + baseJitter;
            const fbItem = {
              type: 'fallback',
              char: ch,
              combined: ch,
              x: cursorX,
              baselineY: gy,
              scaleFactor,
              slantDeg
            };
            items.push(fbItem);
            activeBase = fbItem;
            const gap = baseTracking + charDelta;
            cursorX += glyphW + gap;
            lastAdvanceGap = gap;
          }
        }
      }
      flushPill();
      baselineY += lineStep;
    }

    return { items, pills, totalHeight: Math.max(minHeight, Math.round(baselineY + padBottom)), topStartY, lineStep };
  }

  function drawHandwritingLayout(ctx, layout, fontSize, inkColor, hlColor, offX = 0, offY = 0) {
    ctx.save();
    ctx.translate(offX, offY);
    ctx.fillStyle = hlColor;
    for (const pill of layout.pills) {
      const h = fontSize * 1.05;
      const py = pill.y - fontSize * 0.78;
      const r = h / 2;
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(pill.x - 4, py, pill.width + 8, h, r) : ctx.rect(pill.x - 4, py, pill.width + 8, h);
      ctx.fill();
    }

    const guides = state.guides;
    for (const item of layout.items) {
      if (item.type === 'fallback') {
        ctx.save();
        ctx.translate(item.x, item.baselineY);
        if (item.slantDeg) ctx.transform(1, 0, Math.tan((-item.slantDeg * Math.PI) / 180), 1, 0, 0);
        ctx.fillStyle = inkColor;
        ctx.globalAlpha = item.isListMarker ? 1.0 : 0.86;
        ctx.font = `400 ${Math.round(fontSize * item.scaleFactor)}px "Noto Sans Thai", "Inter", sans-serif`;
        ctx.textBaseline = 'alphabetic';
        ctx.fillText(item.combined || item.char, 0, 0);
        ctx.restore();
        continue;
      }

      const span = Math.max(item.canvasHeight * (guides.baseline - guides.ascender), 1);
      const scale = (fontSize * item.scaleFactor) / span;
      const baselineC = item.canvasHeight * guides.baseline;

      ctx.save();
      if (item.isCombining && item.markPlacement) {
        const mp = item.markPlacement;
        const cx = (mp.mMinX + mp.mMaxX) * 0.5;
        const gx = mp.centerX - cx * mp.mScale;
        const gy = mp.bottomY - mp.mMaxY * mp.mScale;
        ctx.translate(mp.centerX, item.baselineY);
        if (item.slantDeg) ctx.transform(1, 0, Math.tan((-item.slantDeg * Math.PI) / 180), 1, 0, 0);
        ctx.translate(-mp.centerX, -item.baselineY);
        for (const s of item.strokes) drawSmoothStroke(ctx, s, mp.mScale, gx, gy, inkColor);
      } else if (item.isCombining) {
        const gx = item.baseCenterX - 48 * scale;
        const gy = item.baselineY - baselineC * scale;
        for (const s of item.strokes) drawSmoothStroke(ctx, s, scale, gx, gy, inkColor);
      } else {
        ctx.translate(item.x, item.baselineY);
        if (item.slantDeg) ctx.transform(1, 0, Math.tan((-item.slantDeg * Math.PI) / 180), 1, 0, 0);
        const gx = -item.minX * scale;
        const gy = -baselineC * scale;
        for (const s of item.strokes) drawSmoothStroke(ctx, s, scale, gx, gy, inkColor);
      }
      ctx.restore();
    }
    ctx.restore();
  }

  function drawPaperBackground(ctx, width, height, style, topStartY, lineStep) {
    ctx.save();
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    if (style === 'ruled' || style === 'grid') {
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      const step = style === 'grid' ? 24 : Math.max(12, lineStep || 28);
      for (let y = topStartY; y < height; y += step) {
        ctx.moveTo(0, Math.round(y) + 0.5);
        ctx.lineTo(width, Math.round(y) + 0.5);
      }
      if (style === 'grid') {
        for (let x = 24; x < width; x += 24) {
          ctx.moveTo(Math.round(x) + 0.5, 0);
          ctx.lineTo(Math.round(x) + 0.5, height);
        }
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  function renderPreviewCanvas(canvas) {
    if (!canvas) return;
    const width = Math.max(320, canvas.parentElement ? canvas.parentElement.clientWidth : 720);
    const dpr = window.devicePixelRatio || 1;
    const ctx = canvas.getContext('2d');
    const layout = computePreviewLayout(state.previewText, width, state.previewSize, state.previewLineHeight, state.previewSpacing, ctx);
    const height = layout.totalHeight;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = width + 'px';
    canvas.style.height = height + 'px';

    ctx.save();
    ctx.scale(dpr, dpr);
    drawPaperBackground(ctx, width, height, state.paperStyle, layout.topStartY, layout.lineStep);
    drawHandwritingLayout(ctx, layout, state.previewSize, state.previewTextColor, state.previewHighlightColor);
    ctx.restore();
  }

  function buildControlsBarHtml(vals) {
    return `
      <div class="controls-card bg-white rounded-2xl border border-[#E5E5EA] p-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
        <label class="space-y-1">
          <span class="text-[#6E6E73]">${state.lang === 'th' ? 'ขนาดตัวอักษร' : 'Size'}: <strong id="lblSize">${escapeHtml(vals.fontSize)}px</strong></span>
          <input id="ctrlSize" type="range" min="14" max="64" value="${escapeHtml(vals.fontSize)}" class="w-full" />
        </label>
        <label class="space-y-1">
          <span class="text-[#6E6E73]">${state.lang === 'th' ? 'ความต่างลายมือ' : 'Variation'}: <strong id="lblVar">${escapeHtml(state.variation.intensity)}%</strong></span>
          <input id="ctrlVar" type="range" min="0" max="100" value="${escapeHtml(state.variation.intensity)}" class="w-full" />
        </label>
        <label class="space-y-1">
          <span class="text-[#6E6E73]">${state.lang === 'th' ? 'ความเอียง' : 'Slant'}: <strong id="lblSlant">${escapeHtml(state.variation.slantAngle)}°</strong></span>
          <input id="ctrlSlant" type="range" min="-15" max="15" value="${escapeHtml(state.variation.slantAngle)}" class="w-full" />
        </label>
        <label class="space-y-1">
          <span class="text-[#6E6E73]">${state.lang === 'th' ? 'ระยะบรรทัด' : 'Line Height'}: <strong id="lblLh">${escapeHtml(state.previewLineHeight)}</strong></span>
          <input id="ctrlLh" type="range" min="1.3" max="2.6" step="0.05" value="${escapeHtml(state.previewLineHeight)}" class="w-full" />
        </label>
        <label class="space-y-1">
          <span class="text-[#6E6E73]">${state.lang === 'th' ? 'กระดาษ' : 'Paper'}</span>
          <select id="ctrlPaper" class="w-full px-2 py-1 rounded-lg border border-[#E5E5EA] bg-[#FAFAFC]">
            ${PAPER_STYLES.map(ps => `<option value="${ps.id}" ${state.paperStyle === ps.id ? 'selected' : ''}>${ps[state.lang]}</option>`).join('')}
          </select>
        </label>
        <div class="flex items-end gap-2">
          <label class="flex-1 space-y-1">
            <span class="text-[#6E6E73]">${state.lang === 'th' ? 'หมึก' : 'Ink'}</span>
            <input id="ctrlInk" type="color" value="${escapeHtml(vals.inkColor)}" class="w-full h-7 rounded border border-[#E5E5EA] cursor-pointer" />
          </label>
          <label class="flex-1 space-y-1">
            <span class="text-[#6E6E73]">${state.lang === 'th' ? 'ไฮไลต์' : 'Highlight'}</span>
            <input id="ctrlHl" type="color" value="${escapeHtml(vals.hlColor)}" class="w-full h-7 rounded border border-[#E5E5EA] cursor-pointer" />
          </label>
        </div>
      </div>
    `;
  }

  function bindControlsBar(opts) {
    document.getElementById('ctrlSize').addEventListener('input', (e) => {
      const val = Number(e.target.value);
      document.getElementById('lblSize').textContent = val + 'px';
      opts.onSize(val);
    });
    document.getElementById('ctrlVar').addEventListener('input', (e) => {
      state.variation.intensity = Number(e.target.value);
      document.getElementById('lblVar').textContent = state.variation.intensity + '%';
      saveState(false); opts.onRedraw();
    });
    document.getElementById('ctrlSlant').addEventListener('input', (e) => {
      state.variation.slantAngle = Number(e.target.value);
      document.getElementById('lblSlant').textContent = state.variation.slantAngle + '°';
      saveState(false); opts.onRedraw();
    });
    document.getElementById('ctrlLh').addEventListener('input', (e) => {
      state.previewLineHeight = Number(e.target.value);
      document.getElementById('lblLh').textContent = state.previewLineHeight;
      saveState(false); opts.onRedraw();
    });
    document.getElementById('ctrlPaper').addEventListener('change', (e) => {
      state.paperStyle = e.target.value;
      saveState(true); opts.onRedraw();
    });
    document.getElementById('ctrlInk').addEventListener('input', (e) => {
      opts.onInk(e.target.value);
    });
    document.getElementById('ctrlHl').addEventListener('input', (e) => {
      opts.onHighlight(e.target.value);
    });
    document.getElementById('randomSeedBtn').addEventListener('click', () => {
      state.variation.seed = Math.floor(Math.random() * 90000000) + 10000000;
      saveState(false); opts.onRedraw();
    });
  }

  // --- Preview Page ---
  function renderPreviewPage(main) {
    const t = I18N[state.lang];
    const activeProj = getActiveProject();
    const mixedCount = state.mixProjectIds.filter(id => id !== activeProj.id && state.projects.some(p => p.id === id)).length;
    const fontLabel = getFontSelectionLabel();

    main.innerHTML = `
      <div class="app-page app-page-preview max-w-6xl mx-auto space-y-5">
        <div class="page-header-card flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 class="text-2xl font-semibold tracking-tight">${t.preview_title}</h1>
            <p class="text-xs text-[#6E6E73] mt-1">${t.preview_sub}</p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <button id="randomSeedBtn" type="button" class="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-[#E5E5EA] hover:border-[#1D1D1F] text-xs font-medium">
              <i data-lucide="shuffle" class="w-3.5 h-3.5"></i>
              <span>${state.lang === 'th' ? 'สุ่มลายมือใหม่' : 'Randomize'}</span>
            </button>
            <button id="exportPngBtn" type="button" class="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1D1D1F] text-white hover:bg-black text-xs font-medium">
              <i data-lucide="download" class="w-3.5 h-3.5"></i>
              <span>${state.lang === 'th' ? 'ส่งออก PNG' : 'Export PNG'}</span>
            </button>
          </div>
        </div>

        ${buildControlsBarHtml({ fontSize: state.previewSize, inkColor: state.previewTextColor, hlColor: state.previewHighlightColor })}

        <!-- Split Editor + Live Canvas -->
        <div class="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div class="workspace-card editor-card lg:col-span-5 bg-white rounded-2xl border border-[#E5E5EA] p-4 space-y-3">
            <div class="flex items-center justify-between text-xs">
              <span class="font-medium text-[#1D1D1F]">${state.lang === 'th' ? 'พิมพ์ข้อความ (ใช้ ==คำ== เพื่อไฮไลต์, - ลิสต์)' : 'Input (==highlight==, - bullets, 1. lists)'}</span>
              <span class="text-[#8E8E93]">${escapeHtml(fontLabel)}${state.activeProjectId && mixedCount ? ` +${mixedCount}` : ''}</span>
            </div>
            <textarea id="previewInput" rows="12" class="w-full p-3 rounded-xl border border-[#E5E5EA] focus:border-[#1D1D1F] focus:outline-none text-sm leading-relaxed bg-[#FAFAFC]">${escapeHtml(state.previewText)}</textarea>
            <div class="flex items-center justify-between text-[11px] text-[#6E6E73]">
              <span>${state.activeProjectId
                ? (state.lang === 'th' ? 'ตัวอักษรที่วาดแล้วในชุดหลัก:' : 'Drawn glyphs in active set:')
                : (state.lang === 'th' ? 'ตัวอักษรที่มีในชุดที่สุ่ม:' : 'Glyphs available to randomize:')} <strong>${state.activeProjectId ? Object.keys(activeProj.glyphs || {}).length : getAvailableGlyphCount()}</strong></span>
              <button id="goStudioFromPreview" type="button" class="underline hover:text-[#1D1D1F]">${state.lang === 'th' ? 'วาดตัวอักษรเพิ่ม →' : 'Draw more glyphs →'}</button>
            </div>
          </div>

          <div class="workspace-card paper-card lg:col-span-7 bg-white rounded-2xl border border-[#E5E5EA] p-2 shadow-sm overflow-hidden">
            <canvas id="previewCanvas" class="w-full block rounded-xl"></canvas>
          </div>
        </div>
      </div>
    `;

    const canvas = document.getElementById('previewCanvas');
    const redraw = () => renderPreviewCanvas(canvas);
    redraw();

    const previewInput = document.getElementById('previewInput');
    previewInput.addEventListener('input', (e) => {
      state.previewText = e.target.value;
      saveState(false);
      redraw();
    });
    bindControlsBar({
      onSize: (val) => { state.previewSize = val; saveState(false); redraw(); },
      onInk: (val) => { state.previewTextColor = val; saveState(false); redraw(); },
      onHighlight: (val) => { state.previewHighlightColor = val; saveState(false); redraw(); },
      onRedraw: redraw
    });
    document.getElementById('exportPngBtn').addEventListener('click', () => {
      const a = document.createElement('a');
      a.download = `handscript-${Date.now()}.png`;
      a.href = canvas.toDataURL('image/png');
      a.click();
      showToast(state.lang === 'th' ? 'ส่งออกไฟล์ PNG แล้ว' : 'Exported PNG');
    });
    document.getElementById('goStudioFromPreview').addEventListener('click', () => {
      state.tab = 'studio'; saveState(true); renderAll();
    });
    window.__protoResize = redraw;
  }

  // --- Annotate Document Page (PNG / JPG + Draggable Handwriting Textboxes) ---
  async function loadAnnotateFileBlob(blob, fileName, kindHint = null, persist = true) {
    if (blob.size > MAX_DOCUMENT_BYTES) {
      throw new Error(`ขนาดไฟล์ต้องไม่เกิน ${Math.round(MAX_DOCUMENT_BYTES / 1024 / 1024)} MB`);
    }
    const isPdf = kindHint === 'pdf' || /\.pdf$/i.test(fileName) || blob.type === 'application/pdf';
    if (isPdf) {
      if (!window.pdfjsLib || window.__pdfJsUnavailable) {
        throw new Error('ไม่สามารถเปิด PDF ได้ เพราะ PDF.js โหลดไม่สำเร็จ กรุณาใช้เว็บเซิร์ฟเวอร์หรือเชื่อมต่ออินเทอร์เน็ต แล้วลองใหม่');
      }
      window.pdfjsLib.GlobalWorkerOptions.workerSrc =
        'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
      let pdf;
      try {
        pdf = await window.pdfjsLib.getDocument({ data: await blob.arrayBuffer() }).promise;
      } catch (error) {
        throw new Error(`ไม่สามารถอ่าน PDF ได้: ${error instanceof Error ? error.message : String(error)}`);
      }
      const pages = [];
      for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
        const page = await pdf.getPage(pageNumber);
        const baseViewport = page.getViewport({ scale: 1 });
        const scale = Math.max(2, 1588 / baseViewport.width, 2246 / baseViewport.height);
        const viewport = page.getViewport({ scale });
        const renderCanvas = document.createElement('canvas');
        renderCanvas.width = viewport.width;
        renderCanvas.height = viewport.height;
        await page.render({ canvasContext: renderCanvas.getContext('2d'), viewport }).promise;
        const a4Canvas = createA4Canvas(renderCanvas);
        pages.push({ width: A4_PAGE.width, height: A4_PAGE.height, canvas: a4Canvas });
      }
      annotateDoc = { name: fileName, kind: 'pdf', pages, sourceBlob: blob };
      if (persist) {
        try {
          await saveAnnotateFileToIDB({ blob, name: fileName, kind: 'pdf' });
          state.documentMeta = { name: fileName, kind: 'pdf', mimeType: blob.type || 'application/pdf', size: blob.size };
          await saveState(true);
        } catch (error) {
          console.error('Could not save the imported PDF:', error);
          setStorageStatus('error');
          const detail = error instanceof Error ? error.message : String(error);
          showToast(state.lang === 'th' ? `นำเข้าแล้ว แต่บันทึก PDF ไม่สำเร็จ: ${detail}` : `Imported, but could not save the PDF: ${detail}`);
        }
      }
      return true;
    }

    // PNG / JPG image
    const url = URL.createObjectURL(blob);
    try {
      const img = await new Promise((resolve, reject) => {
        const im = new Image();
        im.onload = () => resolve(im);
        im.onerror = reject;
        im.src = url;
      });
      const sourceCanvas = document.createElement('canvas');
      sourceCanvas.width = img.naturalWidth || img.width || A4_PAGE.width;
      sourceCanvas.height = img.naturalHeight || img.height || A4_PAGE.height;
      sourceCanvas.getContext('2d').drawImage(img, 0, 0, sourceCanvas.width, sourceCanvas.height);
      annotateDoc = {
        name: fileName,
        kind: 'image',
        sourceBlob: blob,
        pages: [{ width: A4_PAGE.width, height: A4_PAGE.height, canvas: createA4Canvas(sourceCanvas) }]
      };
      if (persist) {
        try {
          await saveAnnotateFileToIDB({ blob, name: fileName, kind: 'image' });
          state.documentMeta = { name: fileName, kind: 'image', mimeType: blob.type, size: blob.size };
          await saveState(true);
        } catch (error) {
          console.error('Could not save the imported image:', error);
          setStorageStatus('error');
          const detail = error instanceof Error ? error.message : String(error);
          showToast(state.lang === 'th' ? `นำเข้าแล้ว แต่บันทึกภาพไม่สำเร็จ: ${detail}` : `Imported, but could not save the image: ${detail}`);
        }

      }
      return true;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function createA4Canvas(source) {
    const canvas = document.createElement('canvas');
    canvas.width = A4_PAGE.width;
    canvas.height = A4_PAGE.height;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const sourceWidth = source.width || source.naturalWidth || 1;
    const sourceHeight = source.height || source.naturalHeight || 1;
    const scale = Math.min(canvas.width / sourceWidth, canvas.height / sourceHeight);
    const width = sourceWidth * scale;
    const height = sourceHeight * scale;
    ctx.drawImage(source, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
    return canvas;
  }

  function getSelectedBox() {
    if (!Array.isArray(state.annotateBoxes)) state.annotateBoxes = [];
    return state.annotateBoxes.find(b => b.id === state.selectedBoxId) || null;
  }

  function createAnnotateBox(page = 1, xRatio = 0.1, yRatio = 0.14) {
    recordBeforeCanvasChange();
    const id = 'tb_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5);
    const box = {
      id,
      page,
      xRatio: Math.max(0.02, Math.min(0.85, xRatio)),
      yRatio: Math.max(0.02, Math.min(0.9, yRatio)),
      wRatio: 0.48,
      text: state.lang === 'th' ? 'ข้อความใหม่' : 'New note',
      fontSize: state.previewSize || 28,
      color: state.previewTextColor || '#1D1D1F',
      highlightColor: state.previewHighlightColor || '#FEF08A'
    };
    state.annotateBoxes.push(box);
    state.selectedBoxId = id;
    saveState(true);
    return box;
  }

  function getAnnotatePageSpecs() {
    if (annotateDoc.pages && annotateDoc.pages.length > 0) return annotateDoc.pages;
    return [{ width: A4_PAGE.width, height: A4_PAGE.height, canvas: null }];
  }

  function buildCompositeAnnotatePageCanvas(pageIndex) {
    const specs = getAnnotatePageSpecs();
    const spec = specs[pageIndex];
    const baseW = A4_PAGE.width;
    const baseH = A4_PAGE.height;
    const exportScale = spec.canvas ? Math.max(2, spec.width / baseW) : 2;
    const out = document.createElement('canvas');
    out.width = Math.round(baseW * exportScale);
    out.height = Math.round(baseH * exportScale);
    const ctx = out.getContext('2d');
    ctx.save();
    ctx.scale(exportScale, exportScale);

    if (spec.canvas) {
      ctx.drawImage(spec.canvas, 0, 0, baseW, baseH);
    } else {
      const topStartY = 48 + (state.previewSize || 28) * 0.85;
      const lineStep = (state.previewSize || 28) * state.previewLineHeight;
      drawPaperBackground(ctx, baseW, baseH, state.paperStyle, topStartY, lineStep);
    }

    const pageNum = pageIndex + 1;
    const boxes = (state.annotateBoxes || []).filter(b => (b.page || 1) === pageNum);
    for (const box of boxes) {
      const bx = box.xRatio * baseW;
      const by = box.yRatio * baseH;
      const bw = Math.max(80, (box.wRatio || 0.45) * baseW);
      const fs = box.fontSize || 28;
      const layout = computePreviewLayout(box.text || '', bw, fs, state.previewLineHeight, state.previewSpacing, ctx, {
        padX: 4,
        topStartY: fs * 0.9,
        minHeight: Math.round(fs * 1.4),
        padBottom: 8
      });
      drawHandwritingLayout(ctx, layout, fs, box.color || state.previewTextColor, box.highlightColor || state.previewHighlightColor, bx, by);
    }
    for (const stroke of (state.annotateInk || []).filter(item => (item.page || 1) === pageNum)) {
      drawSmoothStroke(ctx, stroke, 1, 0, 0, stroke.color || '#1D1D1F');
    }
    ctx.restore();
    return out;
  }

  function downloadBlob(blob, fileName) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function canvasToBlob(canvas, mimeType, quality) {
    return new Promise((resolve, reject) => {
      canvas.toBlob(blob => {
        if (blob) resolve(blob);
        else reject(new Error('Could not encode page image'));
      }, mimeType, quality);
    });
  }

  function concatBytes(chunks) {
    const length = chunks.reduce((total, chunk) => total + chunk.length, 0);
    const output = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) {
      output.set(chunk, offset);
      offset += chunk.length;
    }
    return output;
  }

  function asciiBytes(value) {
    return new TextEncoder().encode(value);
  }

  function base64ToBytes(value) {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
  }

  async function createPdfFromCanvases(canvases) {
    const encoder = new TextEncoder();
    const objects = [];
    const pageObjects = [];
    const imageObjects = [];

    for (let index = 0; index < canvases.length; index += 1) {
      const canvas = canvases[index];
      const dataUrl = canvas.toDataURL('image/jpeg', 0.94);
      const imageBytes = base64ToBytes(dataUrl.split(',')[1]);
      const pageObjectNumber = 3 + index * 3;
      const imageObjectNumber = pageObjectNumber + 1;
      const pageWidth = 595.28;
      const pageHeight = pageWidth * canvas.height / canvas.width;
      const content = `q\n${pageWidth.toFixed(2)} 0 0 ${pageHeight.toFixed(2)} 0 0 cm\n/Im${index} Do\nQ\n`;

      pageObjects.push(pageObjectNumber);
      imageObjects.push(imageObjectNumber);
      objects.push({
        number: pageObjectNumber,
        bytes: encoder.encode(
          `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth.toFixed(2)} ${pageHeight.toFixed(2)}] ` +
          `/Resources << /XObject << /Im${index} ${imageObjectNumber} 0 R >> >> /Contents ${pageObjectNumber + 2} 0 R >>`
        )
      });
      objects.push({
        number: imageObjectNumber,
        bytes: concatBytes([
          encoder.encode(
            `<< /Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} ` +
            `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${imageBytes.length} >>\nstream\n`
          ),
          imageBytes,
          encoder.encode('\nendstream')
        ])
      });
      objects.push({
        number: pageObjectNumber + 2,
        bytes: concatBytes([
          encoder.encode(`<< /Length ${encoder.encode(content).length} >>\nstream\n`),
          encoder.encode(content),
          encoder.encode('endstream')
        ])
      });
    }

    const chunks = [asciiBytes('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n')];
    const offsets = [0];
    let byteLength = chunks[0].length;
    const allObjects = [
      { number: 1, bytes: asciiBytes('<< /Type /Catalog /Pages 2 0 R >>') },
      {
        number: 2,
        bytes: asciiBytes(`<< /Type /Pages /Kids [${pageObjects.map(number => `${number} 0 R`).join(' ')}] /Count ${pageObjects.length} >>`)
      },
      ...objects.sort((a, b) => a.number - b.number)
    ];

    for (const object of allObjects) {
      offsets[object.number] = byteLength;
      const body = concatBytes([
        asciiBytes(`${object.number} 0 obj\n`),
        object.bytes,
        asciiBytes('\nendobj\n')
      ]);
      chunks.push(body);
      byteLength += body.length;
    }

    const xrefOffset = byteLength;
    const xrefLines = [`xref\n0 ${allObjects.length + 1}\n`, '0000000000 65535 f \n'];
    for (let index = 1; index <= allObjects.length; index += 1) {
      xrefLines.push(`${String(offsets[index]).padStart(10, '0')} 00000 n \n`);
    }
    chunks.push(asciiBytes(
      xrefLines.join('') +
      `trailer\n<< /Size ${allObjects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`
    ));
    return new Blob(chunks, { type: 'application/pdf' });
  }

  async function exportAnnotateDocument(format, baseName) {
    const specs = getAnnotatePageSpecs();
    if (!['png', 'jpg', 'pdf'].includes(format)) throw new Error('Unsupported export format');
    const canvases = [];
    for (let index = 0; index < specs.length; index += 1) {
      canvases.push(buildCompositeAnnotatePageCanvas(index));
    }
    if (format === 'pdf') {
      const blob = await createPdfFromCanvases(canvases);
      downloadBlob(blob, `${baseName}.pdf`);
      showToast(state.lang === 'th' ? 'ส่งออกไฟล์ PDF แล้ว' : 'Exported PDF');
      return;
    }

    const mimeType = format === 'png' ? 'image/png' : 'image/jpeg';
    const images = [];
    for (let idx = 0; idx < canvases.length; idx++) {
      const canvas = canvases[idx];
      const blob = await canvasToBlob(canvas, mimeType, format === 'jpg' ? 0.94 : undefined);
      images.push({
        name: specs.length > 1 ? `${baseName}-page-${idx + 1}.${format}` : `${baseName}.${format}`,
        blob
      });
    }

    images.forEach(image => downloadBlob(image.blob, image.name));
    showToast(state.lang === 'th' ? `ส่งออก ${images.length} ไฟล์แล้ว` : `Exported ${images.length} files`);
  }

  function drawInkLayer(canvas, pageNum, stageWidth, stageHeight = getA4DisplaySize(1).height) {
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(stageWidth * dpr);
    canvas.height = Math.round(stageHeight * dpr);
    canvas.style.width = `${stageWidth}px`;
    canvas.style.height = `${stageHeight}px`;
    const ctx = canvas.getContext('2d');
    const scaleX = dpr * stageWidth / A4_PAGE.width;
    const scaleY = dpr * stageHeight / A4_PAGE.height;
    ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
    ctx.clearRect(0, 0, A4_PAGE.width, A4_PAGE.height);
    for (const stroke of (state.annotateInk || []).filter(item => (item.page || 1) === pageNum)) {
      drawSmoothStroke(ctx, stroke, 1, 0, 0, stroke.color || '#1D1D1F');
    }
  }

  function bindCanvasInkLayer(canvas, pageNum, stageWidth, stageHeight, redraw) {
    if (!canvas) return;
    let activeStroke = null;
    const pointFromEvent = (event) => {
      const rect = canvas.getBoundingClientRect();
      return {
        ...getLogicalPoint(event.clientX, event.clientY, rect),
        pressure: event.pointerType === 'pen' && event.pressure > 0 ? event.pressure : 0.5
      };
    };
    const strokeHit = (stroke, point) => {
      const radius = Math.max(10, (stroke.width || 3) * 2);
      return stroke.points.some(p => Math.hypot(p.x - point.x, p.y - point.y) <= radius);
    };

    canvas.addEventListener('pointerdown', (event) => {
      if (!['pen', 'eraser'].includes(workspaceState.canvasTool)) return;
      event.preventDefault();
      canvas.setPointerCapture(event.pointerId);
      const point = pointFromEvent(event);
      if (workspaceState.canvasTool === 'eraser') {
        const strokes = (state.annotateInk || []).filter(stroke => (stroke.page || 1) === pageNum);
        let target = null;
        for (let index = strokes.length - 1; index >= 0; index -= 1) {
          if (strokeHit(strokes[index], point)) {
            target = strokes[index];
            break;
          }
        }
        if (target) {
          const beforeErase = createWorkspaceSnapshot();
          state.annotateInk = state.annotateInk.filter(stroke => stroke !== target);
          pushHistorySnapshot(beforeErase);
          saveState(false);
          redraw();
        }
        return;
      }
      activeStroke = {
        page: pageNum,
        points: [point],
        width: Number(document.getElementById('dockSize').value) || 3,
        color: document.getElementById('dockInkColor').value || '#1D1D1F'
      };
      const beforeStroke = createWorkspaceSnapshot();
      state.annotateInk.push(activeStroke);
      pushHistorySnapshot(beforeStroke);
      drawInkLayer(canvas, pageNum, stageWidth, stageHeight);
    });

    canvas.addEventListener('pointermove', (event) => {
      if (!activeStroke) return;
      event.preventDefault();
      const point = pointFromEvent(event);
      const last = activeStroke.points[activeStroke.points.length - 1];
      if (Math.hypot(point.x - last.x, point.y - last.y) >= 1.2) {
        activeStroke.points.push(point);
        drawInkLayer(canvas, pageNum, stageWidth, stageHeight);
      }
    });

    const finishStroke = () => {
      if (!activeStroke) return;
      activeStroke = null;
      saveState(true);
      updateHistoryButtons();
    };
    canvas.addEventListener('pointerup', finishStroke);
    canvas.addEventListener('pointercancel', finishStroke);
  }

  function renderAnnotatePage(main) {
    const t = I18N[state.lang];
    const activeProj = getActiveProject();
    const mixedCount = state.mixProjectIds.filter(id => id !== activeProj.id && state.projects.some(p => p.id === id)).length;
    const fontLabel = getFontSelectionLabel();
    const selBox = getSelectedBox();
    const pageSpecs = getAnnotatePageSpecs();

    main.innerHTML = `
      <div class="app-page app-page-annotate">
        <div class="page-header-card flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 class="text-2xl font-semibold tracking-tight">${t.annotate_title}</h1>
            <p class="text-xs text-[#6E6E73] mt-1">${t.annotate_sub}</p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <label class="cursor-pointer inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-[#E5E5EA] hover:border-[#1D1D1F] text-xs font-medium">
              <i data-lucide="file-up" class="w-3.5 h-3.5"></i>
              <span>${state.lang === 'th' ? 'นำเข้า PNG / JPG' : 'Import PNG / JPG'}</span>
              <input id="annotateFileInput" type="file" accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg" class="hidden" />
            </label>
            <button id="togglePlaceBoxBtn" type="button" class="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-medium ${isPlacingBoxMode ? 'bg-[#1D1D1F] text-white border-[#1D1D1F]' : 'bg-white border-[#E5E5EA] hover:border-[#1D1D1F]'}">
              <i data-lucide="plus-square" class="w-3.5 h-3.5"></i>
              <span>${isPlacingBoxMode ? (state.lang === 'th' ? 'คลิกบนเอกสารเพื่อวาง...' : 'Click page to place...') : (state.lang === 'th' ? 'เพิ่มกล่องข้อความ' : 'Add Textbox')}</span>
            </button>
            <button id="randomSeedBtn" type="button" class="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-[#E5E5EA] hover:border-[#1D1D1F] text-xs font-medium">
              <i data-lucide="shuffle" class="w-3.5 h-3.5"></i>
              <span>${state.lang === 'th' ? 'สุ่มลายมือใหม่' : 'Randomize'}</span>
            </button>
            <button id="openExportModalBtn" type="button" class="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1D1D1F] text-white hover:bg-black text-xs font-medium">
              <i data-lucide="download" class="w-3.5 h-3.5"></i>
              <span>${state.lang === 'th' ? 'ส่งออกไฟล์' : 'Export File'}</span>
            </button>
          </div>
        </div>

        ${buildControlsBarHtml({
          fontSize: selBox ? selBox.fontSize : state.previewSize,
          inkColor: selBox ? selBox.color : state.previewTextColor,
          hlColor: selBox ? selBox.highlightColor : state.previewHighlightColor
        })}

        <!-- Split Editor + Interactive Document Stage (Same layout as Preview) -->
        <div class="annotate-layout annotate-full-bleed">
          <div id="annotateStageList" class="annotate-stage-list annotate-stage-full-bleed a4-page-flow">
            ${pageSpecs.map((spec, idx) => `
              <div data-page-stage="${idx + 1}" class="document-page-card a4-page relative bg-white overflow-hidden ${isPlacingBoxMode ? 'cursor-crosshair ring-2 ring-[#1D1D1F]/25' : ''}">
                <canvas data-page-bg="${idx + 1}" class="w-full block"></canvas>
                <div data-page-overlay="${idx + 1}" class="absolute inset-0"></div>
                <canvas data-ink-layer="${idx + 1}" class="canvas-ink-layer ${workspaceState.canvasTool === 'pen' ? 'is-drawing' : workspaceState.canvasTool === 'eraser' ? 'is-drawing is-erasing' : ''}"></canvas>
                ${pageSpecs.length > 1 ? `<div class="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-full bg-black/60 text-white text-[10px] pointer-events-none">${idx + 1} / ${pageSpecs.length}</div>` : ''}
              </div>
            `).join('')}
          </div>
        </div>
      </div>
      <div id="annotateExportModal" class="fixed inset-0 z-50 hidden items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-labelledby="exportModalTitle">
        <div class="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl space-y-4">
          <div class="flex items-start justify-between gap-3">
            <div>
              <h2 id="exportModalTitle" class="text-lg font-semibold">${state.lang === 'th' ? 'ส่งออกเอกสาร' : 'Export document'}</h2>
              <p class="mt-1 text-xs text-[#6E6E73]">${state.lang === 'th' ? `เอกสารมี ${pageSpecs.length} หน้า` : `Document has ${pageSpecs.length} page(s)`}</p>
            </div>
            <button id="closeExportModalBtn" type="button" class="rounded-lg px-2 py-1 text-[#6E6E73] hover:bg-[#F5F5F7]" aria-label="${state.lang === 'th' ? 'ปิด' : 'Close'}">×</button>
          </div>
          <label class="block space-y-1.5 text-xs font-medium">
            <span>${state.lang === 'th' ? 'รูปแบบไฟล์' : 'File format'}</span>
            <select id="exportFormatSelect" class="w-full rounded-xl border border-[#E5E5EA] bg-white px-3 py-2 text-sm focus:border-[#1D1D1F] focus:outline-none">
              <option value="png">PNG</option>
              <option value="jpg">JPG</option>
              <option value="pdf">PDF</option>
            </select>
          </label>
          <label class="block space-y-1.5 text-xs font-medium">
            <span>${state.lang === 'th' ? 'ชื่อไฟล์' : 'File name'}</span>
            <input id="exportFileNameInput" type="text" maxlength="120" class="w-full rounded-xl border border-[#E5E5EA] px-3 py-2 text-sm focus:border-[#1D1D1F] focus:outline-none" />
          </label>
          <p id="exportFileHint" class="rounded-xl bg-[#F5F5F7] p-3 text-xs text-[#6E6E73]"></p>
          <div class="flex justify-end gap-2">
            <button id="cancelExportBtn" type="button" class="rounded-xl border border-[#E5E5EA] px-3 py-2 text-xs font-medium hover:bg-[#F5F5F7]">${state.lang === 'th' ? 'ยกเลิก' : 'Cancel'}</button>
            <button id="confirmExportBtn" type="button" class="rounded-xl bg-[#1D1D1F] px-3.5 py-2 text-xs font-medium text-white hover:bg-black">${state.lang === 'th' ? 'ส่งออก' : 'Export'}</button>
          </div>
        </div>
      </div>
    `;

    const drawAllStages = () => {
      pageSpecs.forEach((spec, idx) => {
        const pageNum = idx + 1;
        const stageEl = main.querySelector(`[data-page-stage="${pageNum}"]`);
        const bgCanvas = main.querySelector(`[data-page-bg="${pageNum}"]`);
        const overlayEl = main.querySelector(`[data-page-overlay="${pageNum}"]`);
        if (!stageEl || !bgCanvas || !overlayEl) return;
        addSafeListener(stageEl, 'pointerdown', () => {
          workspaceState.activePage = pageNum;
          const label = document.getElementById('pageCountLabel');
          if (label) label.textContent = `หน้า ${pageNum} / ${pageSpecs.length}`;
        });

        const { width: stageW, height: stageH } = getA4DisplaySize(workspaceState.canvasZoom);
        stageEl.style.width = `${stageW}px`;
        stageEl.style.height = `${stageH}px`;
        stageEl.style.flex = '0 0 auto';
        const dpr = window.devicePixelRatio || 1;
        bgCanvas.width = Math.round(stageW * dpr);
        bgCanvas.height = Math.round(stageH * dpr);
        bgCanvas.style.width = stageW + 'px';
        bgCanvas.style.height = stageH + 'px';

        const bctx = bgCanvas.getContext('2d');
        bctx.save();
        bctx.scale(dpr, dpr);
        if (spec.canvas) {
          bctx.drawImage(spec.canvas, 0, 0, stageW, stageH);
        } else {
          const topStartY = 48 + (state.previewSize || 28) * 0.85;
          const lineStep = (state.previewSize || 28) * state.previewLineHeight;
          drawPaperBackground(bctx, stageW, stageH, state.paperStyle, topStartY, lineStep);
        }
        bctx.restore();

        const inkCanvas = main.querySelector(`[data-ink-layer="${pageNum}"]`);
        drawInkLayer(inkCanvas, pageNum, stageW, stageH);
        if (inkCanvas && inkCanvas.dataset.bound !== 'true') {
          inkCanvas.dataset.bound = 'true';
          bindCanvasInkLayer(inkCanvas, pageNum, stageW, stageH, drawAllStages);
        }

        // Render textboxes on this page
        overlayEl.innerHTML = '';
        const boxes = (state.annotateBoxes || []).filter(b => (b.page || 1) === pageNum);
        const scaleFromA4 = stageW / A4_PAGE.width;

        boxes.forEach((box) => {
          const isSel = state.selectedBoxId === box.id;
          const boxEl = document.createElement('div');
          boxEl.className = `tb-box absolute rounded-lg cursor-move ${isSel ? 'is-selected' : ''}`;
          boxEl.style.left = (box.xRatio * 100) + '%';
          boxEl.style.top = (box.yRatio * 100) + '%';
          boxEl.style.width = ((box.wRatio || 0.45) * 100) + '%';

          const tbCanvas = document.createElement('canvas');
          tbCanvas.className = 'w-full block pointer-events-none';
          const bwLogical = Math.max(80, (box.wRatio || 0.45) * A4_PAGE.width);
          const fsLogical = box.fontSize || 28;
          const dispW = Math.max(40, Math.round(bwLogical * scaleFromA4));
          const tctx = tbCanvas.getContext('2d');
          const renderBoxCanvas = () => {
            const layout = computePreviewLayout(box.text || ' ', bwLogical, fsLogical, state.previewLineHeight, state.previewSpacing, tctx, {
              padX: 4,
              topStartY: fsLogical * 0.9,
              minHeight: Math.round(fsLogical * 1.4),
              padBottom: 8
            });
            const dispH = Math.max(24, Math.round(layout.totalHeight * scaleFromA4));
            tbCanvas.width = Math.round(dispW * dpr);
            tbCanvas.height = Math.round(dispH * dpr);
            tbCanvas.style.height = dispH + 'px';
            tctx.save();
            tctx.scale(dpr * scaleFromA4, dpr * scaleFromA4);
            drawHandwritingLayout(tctx, layout, fsLogical, box.color || state.previewTextColor, box.highlightColor || state.previewHighlightColor);
            tctx.restore();
          };
          renderBoxCanvas();
          boxEl.dataset.boxId = box.id;
          boxEl.appendChild(tbCanvas);

          boxEl.addEventListener('dblclick', (e) => {
            if (e.target.closest('.tb-inline-editor')) return;
            e.stopPropagation();
            updateAnnotateBoxSelection(box);
            boxEl.classList.add('is-editing');
            beginHistoryTransaction();
            saveState(false);
            const editor = document.createElement('textarea');
            editor.className = 'tb-inline-editor absolute inset-0 z-10 h-full w-full resize-none rounded-lg border border-[#1D1D1F] bg-white/95 p-2 text-sm leading-relaxed text-[#1D1D1F] shadow-sm focus:outline-none';
            const boxNumber = (state.annotateBoxes || []).findIndex(item => item.id === box.id) + 1;
            editor.setAttribute('aria-label', state.lang === 'th' ? `แก้ไขกล่องข้อความ ${boxNumber}` : `Edit textbox ${boxNumber}`);
            editor.value = box.text || '';
            boxEl.appendChild(editor);
            editor.addEventListener('input', () => {
              box.text = editor.value;
              saveState(false);
            });
            const finishEditing = () => {
              box.text = editor.value;
              editor.remove();
              boxEl.classList.remove('is-editing');
              renderBoxCanvas();
              state.selectedBoxId = null;
              commitHistoryTransaction();
              saveState(true);
              updateAnnotateBoxSelection(null);
            };
            editor.addEventListener('blur', finishEditing, { once: true });
            editor.addEventListener('keydown', (event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                editor.blur();
              }
            });
            editor.focus();
            editor.select();
          });

          const resizeHandle = document.createElement('div');
          resizeHandle.className = 'tb-resize-handle absolute top-1/2 -right-1.5 -translate-y-1/2 w-3 h-6 rounded-full bg-[#1D1D1F] cursor-ew-resize ' + (isSel ? 'opacity-90' : 'opacity-0');
          boxEl.appendChild(resizeHandle);

          // Drag to move
          boxEl.addEventListener('pointerdown', (e) => {
            if (e.target === resizeHandle || e.target.closest('.tb-inline-editor')) return;
            e.stopPropagation();
            e.preventDefault();
            if (state.selectedBoxId !== box.id) {
              updateAnnotateBoxSelection(box);
              saveState(false);
            }
            boxEl.classList.add('is-active');
            recordBeforeCanvasChange();
            const rect = overlayEl.getBoundingClientRect();
            const startX = e.clientX, startY = e.clientY;
            const origX = box.xRatio, origY = box.yRatio;
            const onMove = (ev) => {
              box.xRatio = Math.max(0, Math.min(0.92, origX + (ev.clientX - startX) / rect.width));
              box.yRatio = Math.max(0, Math.min(0.95, origY + (ev.clientY - startY) / rect.height));
              boxEl.style.left = (box.xRatio * 100) + '%';
              boxEl.style.top = (box.yRatio * 100) + '%';
            };
            const onUp = () => {
              window.removeEventListener('pointermove', onMove);
              window.removeEventListener('pointerup', onUp);
              boxEl.classList.remove('is-active');
              saveState(true);
            };
            window.addEventListener('pointermove', onMove);
            window.addEventListener('pointerup', onUp);
          });

          // Drag right edge to resize width
          resizeHandle.addEventListener('pointerdown', (e) => {
            e.stopPropagation();
            e.preventDefault();
            boxEl.classList.add('is-active');
            recordBeforeCanvasChange();
            const rect = overlayEl.getBoundingClientRect();
            const startX = e.clientX;
            const origW = box.wRatio || 0.45;
            const onMove = (ev) => {
              box.wRatio = Math.max(0.14, Math.min(0.95 - box.xRatio, origW + (ev.clientX - startX) / rect.width));
              boxEl.style.width = (box.wRatio * 100) + '%';
            };
            const onUp = () => {
              window.removeEventListener('pointermove', onMove);
              window.removeEventListener('pointerup', onUp);
              boxEl.classList.remove('is-active');
              saveState(true);
              drawAllStages();
            };
            window.addEventListener('pointermove', onMove);
            window.addEventListener('pointerup', onUp);
          });

          overlayEl.appendChild(boxEl);
        });

        // Click-to-place or double-click on empty stage area
        addSafeListener(overlayEl, 'click', (e) => {
          if (e.target !== overlayEl) return;
          state.selectedBoxId = null;
          if (!isPlacingBoxMode) {
            saveState(false);
            updateAnnotateBoxSelection(null);
            return;
          }
          const rect = overlayEl.getBoundingClientRect();
          const point = getLogicalPoint(e.clientX, e.clientY, rect);
          createAnnotateBox(pageNum, point.x / A4_PAGE.width, point.y / A4_PAGE.height);
          isPlacingBoxMode = false;
          renderAllPreservingScroll();
          const boxEl = main.querySelector(`[data-box-id="${state.selectedBoxId}"]`);
          boxEl?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
        });
        addSafeListener(overlayEl, 'dblclick', (e) => {
          if (e.target !== overlayEl) return;
          const rect = overlayEl.getBoundingClientRect();
          const point = getLogicalPoint(e.clientX, e.clientY, rect);
          createAnnotateBox(pageNum, point.x / A4_PAGE.width, point.y / A4_PAGE.height);
          renderAllPreservingScroll();
          const boxEl = main.querySelector(`[data-box-id="${state.selectedBoxId}"]`);
          boxEl?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
        });
      });
    };

    const updateAnnotateBoxSelection = (box) => {
      state.selectedBoxId = box?.id || null;
      if (!box) {
        main.querySelectorAll('.tb-box').forEach(el => {
          el.classList.remove('is-selected', 'is-active', 'is-editing');
          el.querySelector('.tb-resize-handle')?.classList.add('opacity-0');
          el.querySelector('.tb-resize-handle')?.classList.remove('opacity-90');
        });
        return;
      }
      const boxNumber = (state.annotateBoxes || []).findIndex(item => item.id === box.id) + 1;
      const status = main.querySelector('#annotateSelectedBoxStatus');
      if (status) {
        status.textContent = state.lang === 'th' ? `กำลังแก้ไขกล่อง #${boxNumber}` : `Editing box #${boxNumber}`;
      }
      const sizeInput = main.querySelector('#ctrlSize');
      if (sizeInput) {
        sizeInput.value = box.fontSize || state.previewSize;
        const label = main.querySelector('#lblSize');
        if (label) label.textContent = `${sizeInput.value}px`;
      }
      const inkInput = main.querySelector('#ctrlInk');
      if (inkInput) inkInput.value = box.color || state.previewTextColor;
      const highlightInput = main.querySelector('#ctrlHl');
      if (highlightInput) highlightInput.value = box.highlightColor || state.previewHighlightColor;
      main.querySelectorAll('.tb-box').forEach(el => {
        const selected = el.dataset.boxId === box.id;
        el.classList.toggle('is-selected', selected);
        const handle = el.querySelector('.tb-resize-handle');
        if (handle) {
          handle.classList.toggle('opacity-90', selected);
          handle.classList.toggle('opacity-0', !selected);
        }
      });
    };

    drawAllStages();

    bindControlsBar({
      onSize: (val) => {
        state.previewSize = val;
        const b = getSelectedBox();
        if (b) b.fontSize = val;
        saveState(false); drawAllStages();
      },
      onInk: (val) => {
        state.previewTextColor = val;
        const b = getSelectedBox();
        if (b) b.color = val;
        saveState(false); drawAllStages();
      },
      onHighlight: (val) => {
        state.previewHighlightColor = val;
        const b = getSelectedBox();
        if (b) b.highlightColor = val;
        saveState(false); drawAllStages();
      },
      onRedraw: drawAllStages
    });

    document.getElementById('annotateFileInput').addEventListener('change', async (e) => {
      const input = e.currentTarget;
      const f = input.files[0];
      if (!f) {
        input.value = '';
        return;
      }
      try {
        showToast(state.lang === 'th' ? `กำลังโหลด ${f.name}...` : `Loading ${f.name}...`);
        const ok = await loadAnnotateFileBlob(f, f.name, null, true);
        if (ok) {
          showToast(state.lang === 'th' ? `นำเข้า ${f.name} เรียบร้อย` : `Imported ${f.name}`);
          renderAllPreservingScroll();
        }
      } catch (error) {
        console.error('Document import failed:', error);
        const detail = error instanceof Error ? error.message : String(error);
        showToast(state.lang === 'th' ? `ไม่สามารถเปิดไฟล์นี้ได้: ${detail}` : `Could not open file: ${detail}`);
      } finally {
        input.value = '';
      }
    });

    document.getElementById('togglePlaceBoxBtn').addEventListener('click', () => {
      isPlacingBoxMode = !isPlacingBoxMode;
      renderAllPreservingScroll();
    });

    const exportModal = document.getElementById('annotateExportModal');
    const exportFormat = document.getElementById('exportFormatSelect');
    const exportName = document.getElementById('exportFileNameInput');
    const exportHint = document.getElementById('exportFileHint');
    const closeExportModal = () => {
      exportModal.classList.add('hidden');
      exportModal.classList.remove('flex');
    };
    const updateExportHint = () => {
      const format = exportFormat.value;
      const name = exportName.value.trim() || 'document';
      exportHint.textContent = pageSpecs.length > 1 && format !== 'pdf'
        ? (state.lang === 'th' ? `จะส่งออก ${pageSpecs.length} ไฟล์ ${format.toUpperCase()}` : `Will export ${pageSpecs.length} ${format.toUpperCase()} files`)
        : (state.lang === 'th' ? `ชื่อไฟล์: ${name}.${format}` : `File name: ${name}.${format}`);
    };
    const openExportModal = () => {
      const sourceName = annotateDoc.name ? annotateDoc.name.replace(/\.[^.]+$/, '') : `annotated-${Date.now()}`;
      exportName.value = annotateDoc.name ? `${sourceName}-annotated` : sourceName;
      exportFormat.value = 'png';
      updateExportHint();
      exportModal.classList.remove('hidden');
      exportModal.classList.add('flex');
      exportFormat.focus();
    };

    document.getElementById('openExportModalBtn').addEventListener('click', openExportModal);
    document.getElementById('closeExportModalBtn').addEventListener('click', closeExportModal);
    document.getElementById('cancelExportBtn').addEventListener('click', closeExportModal);
    exportModal.addEventListener('click', (e) => {
      if (e.target === exportModal) closeExportModal();
    });
    exportFormat.addEventListener('change', updateExportHint);
    exportName.addEventListener('input', updateExportHint);

    document.getElementById('confirmExportBtn').addEventListener('click', async (e) => {
      const button = e.currentTarget;
      const baseName = exportName.value.trim()
        .replace(/\.(png|jpe?g|pdf)$/i, '')
        .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
        .replace(/[. ]+$/g, '');
      if (!baseName) {
        showToast(state.lang === 'th' ? 'กรุณาระบุชื่อไฟล์' : 'Enter a file name');
        exportName.focus();
        return;
      }

      button.disabled = true;
      button.textContent = state.lang === 'th' ? 'กำลังส่งออก...' : 'Exporting...';
      try {
        await exportAnnotateDocument(exportFormat.value, baseName);
        closeExportModal();
      } catch (error) {
        console.error('Document export failed:', error);
        const detail = error instanceof Error ? error.message : String(error);
        showToast(state.lang === 'th' ? `ส่งออกไม่สำเร็จ: ${detail}` : `Export failed: ${detail}`);
      } finally {
        button.disabled = false;
        button.textContent = state.lang === 'th' ? 'ส่งออก' : 'Export';
      }
    });

    window.__protoResize = drawAllStages;
  }

  // --- Writing Studio Page (Offscreen Base Cache + Multi-Instance Variation) ---
  function renderStudioBaseLayer(baseCanvas, spec, strokes, width, height) {
    const ctx = baseCanvas.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    const tw = Math.round(width * dpr), th = Math.round(height * dpr);
    if (baseCanvas.width !== tw || baseCanvas.height !== th) { baseCanvas.width = tw; baseCanvas.height = th; }
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    const drawGuide = (ratio, color, dashed = true) => {
      const y = Math.round(height * ratio) + 0.5;
      ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = 1;
      if (dashed) ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(width, y); ctx.stroke();
      ctx.restore();
    };
    drawGuide(state.guides.ascender, 'rgba(148, 163, 184, 0.35)', true);
    drawGuide(state.guides.xHeight, 'rgba(37, 99, 235, 0.18)', true);
    drawGuide(state.guides.baseline, 'rgba(29, 29, 31, 0.25)', false);
    drawGuide(state.guides.descender, 'rgba(148, 163, 184, 0.35)', true);

    if (state.showCenterGuide) {
      const cx = Math.round(width / 2) + 0.5;
      ctx.save(); ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)'; ctx.setLineDash([2, 4]);
      ctx.beginPath(); ctx.moveTo(cx, 0); ctx.lineTo(cx, height); ctx.stroke(); ctx.restore();
    }

    if (state.showGhostChar && strokes.length === 0) {
      ctx.save();
      ctx.fillStyle = 'rgba(29, 29, 31, 0.08)';
      ctx.font = `400 ${Math.round(height * 0.46)}px "Noto Sans Thai", "Inter", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(spec.isCombining ? '◌' + spec.char : spec.char, width / 2, height * state.guides.baseline);
      ctx.restore();
    }
    for (const s of strokes) drawSmoothStroke(ctx, s, 1, 0, 0, '#1D1D1F');
    ctx.restore();
  }

  function ensureGlyphRecord(proj, spec) {
    if (!proj.glyphs[spec.codepoint]) {
      proj.glyphs[spec.codepoint] = {
        codepoint: spec.codepoint,
        character: spec.char,
        category: spec.category,
        canvasWidth: state.cellWidth,
        canvasHeight: Math.round(state.cellWidth * 1.25),
        strokes: [],
        instances: [{ id: `inst_${spec.codepoint}_0`, strokes: [], createdAt: new Date().toISOString() }],
        activeInstanceIdx: 0,
        isCompleted: false,
        updatedAt: new Date().toISOString()
      };
    }
    const g = proj.glyphs[spec.codepoint];
    if (!Array.isArray(g.instances) || g.instances.length === 0) {
      g.instances = [{ id: `inst_${spec.codepoint}_0`, strokes: g.strokes || [], createdAt: new Date().toISOString() }];
      g.activeInstanceIdx = 0;
    }
    return g;
  }

  function attachStudioCellEvents(card, canvas, spec) {
    const proj = getActiveProject();
    const w = state.cellWidth, h = Math.round(w * 1.25);
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);

    const baseCache = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    let activeStroke = null, activePointerId = null, lastPenTime = 0, rafPending = false, cachedRect = null;

    const getGlyphStrokes = () => {
      const g = proj.glyphs[spec.codepoint];
      if (!g) return [];
      const idx = Math.min(g.activeInstanceIdx || 0, (g.instances || []).length - 1);
      return (g.instances && g.instances[idx] && g.instances[idx].strokes) || g.strokes || [];
    };

    const setGlyphStrokes = (nextStrokes) => {
      const g = ensureGlyphRecord(proj, spec);
      const idx = Math.min(g.activeInstanceIdx || 0, g.instances.length - 1);
      g.instances[idx] = { ...g.instances[idx], strokes: nextStrokes };
      g.strokes = g.instances[0].strokes;
      g.canvasWidth = w;
      g.canvasHeight = h;
      g.isCompleted = g.instances.some(it => it.strokes && it.strokes.length > 0);
      g.updatedAt = new Date().toISOString();
      proj.updatedAt = g.updatedAt;
      saveState(false);
    };

    const rebuildBase = () => {
      renderStudioBaseLayer(baseCache, spec, getGlyphStrokes(), w, h);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(baseCache, 0, 0);
    };

    const renderFrame = () => {
      rafPending = false;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(baseCache, 0, 0);
      if (activeStroke) {
        ctx.save();
        ctx.scale(dpr, dpr);
        drawSmoothStroke(ctx, activeStroke, 1, 0, 0, '#1D1D1F');
        ctx.restore();
      }
    };

    const scheduleRender = () => {
      if (!rafPending) { rafPending = true; requestAnimationFrame(renderFrame); }
    };

    const updateChrome = () => {
      const g = proj.glyphs[spec.codepoint];
      const strokes = getGlyphStrokes();
      const done = strokes.length > 0;
      const badge = card.querySelector('[data-badge]');
      if (badge) badge.className = done ? 'w-2 h-2 rounded-full bg-[#1D1D1F]' : 'w-2 h-2 rounded-full bg-[#E5E5EA]';
      const clearBtn = card.querySelector('[data-clear]');
      if (clearBtn) clearBtn.disabled = !done;
      const undoBtn = card.querySelector('[data-undo]');
      if (undoBtn) undoBtn.disabled = !done;
      const varLbl = card.querySelector('[data-var-label]');
      if (varLbl && g && g.instances) {
        varLbl.textContent = `${(g.activeInstanceIdx || 0) + 1}/${g.instances.length}`;
      }
      const deleteVarBtn = card.querySelector('[data-del-var]');
      if (deleteVarBtn) deleteVarBtn.disabled = !g || g.instances.length <= 1;
    };

    const getPt = (e) => {
      const rect = cachedRect || canvas.getBoundingClientRect();
      const pr = (e.pointerType === 'pen' && e.pressure > 0) ? e.pressure : 0.52;
      return {
        x: Number((e.clientX - rect.left).toFixed(2)),
        y: Number((e.clientY - rect.top).toFixed(2)),
        pressure: Number(pr.toFixed(3))
      };
    };

    canvas.addEventListener('pointerdown', (e) => {
      const now = e.timeStamp || Date.now();
      const pType = e.pointerType || 'mouse';
      if (pType === 'touch') {
        if (state.inputMode === 'pencil_only') return;
        if (activePointerId !== null) return;
        if (lastPenTime > 0 && now - lastPenTime < 450) return;
        if (Math.max(e.width || 1, e.height || 1) >= 24) return;
      }
      if (pType === 'pen') lastPenTime = now;
      e.preventDefault();

      activePointerId = e.pointerId;
      cachedRect = canvas.getBoundingClientRect();
      try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
      activeStroke = { id: 'st_' + Date.now(), width: proj.strokeWidth || 3.2, points: [getPt(e)] };
      scheduleRender();
    });

    canvas.addEventListener('pointermove', (e) => {
      if (!activeStroke || activePointerId !== e.pointerId) return;
      e.preventDefault();
      const raw = getPt(e);
      const pts = activeStroke.points;
      const prev = pts[pts.length - 1];
      if (Math.hypot(raw.x - prev.x, raw.y - prev.y) >= 1.1) {
        const alpha = 1 - Math.min(0.75, Math.max(0.1, state.smoothing || 0.45));
        pts.push({
          x: Number((prev.x + (raw.x - prev.x) * alpha).toFixed(2)),
          y: Number((prev.y + (raw.y - prev.y) * alpha).toFixed(2)),
          pressure: Number((prev.pressure * 0.4 + raw.pressure * 0.6).toFixed(3))
        });
        scheduleRender();
      }
    });

    const finish = (e) => {
      if (e && activePointerId !== null && e.pointerId !== activePointerId) return;
      activePointerId = null;
      cachedRect = null;
      if (!activeStroke) return;
      const doneStroke = activeStroke;
      activeStroke = null;
      setGlyphStrokes([...getGlyphStrokes(), doneStroke]);
      rebuildBase();
      updateChrome();
    };
    canvas.addEventListener('pointerup', finish);
    canvas.addEventListener('pointercancel', finish);

    card.querySelector('[data-clear]').addEventListener('click', () => {
      setGlyphStrokes([]);
      rebuildBase();
      updateChrome();
    });

    card.querySelector('[data-undo]').addEventListener('click', () => {
      const strokes = getGlyphStrokes();
      if (!strokes.length) return;
      setGlyphStrokes(strokes.slice(0, -1));
      rebuildBase();
      updateChrome();
    });

    card.querySelector('[data-add-var]').addEventListener('click', () => {
      const g = ensureGlyphRecord(proj, spec);
      if (g.instances.length >= 5) {
        showToast(state.lang === 'th' ? 'จำกัดสูงสุด 5 แบบต่ออักขระ' : 'Max 5 variations per glyph');
        return;
      }
      g.instances.push({ id: `inst_${spec.codepoint}_${Date.now()}`, strokes: [], createdAt: new Date().toISOString() });
      g.activeInstanceIdx = g.instances.length - 1;
      saveState(true);
      rebuildBase();
      updateChrome();
    });

    card.querySelector('[data-next-var]').addEventListener('click', () => {
      const g = ensureGlyphRecord(proj, spec);
      g.activeInstanceIdx = ((g.activeInstanceIdx || 0) + 1) % g.instances.length;
      saveState(false);
      rebuildBase();
      updateChrome();
    });

    card.querySelector('[data-del-var]').addEventListener('click', () => {
      const g = ensureGlyphRecord(proj, spec);
      if (g.instances.length <= 1) return;
      const activeIdx = Math.min(g.activeInstanceIdx || 0, g.instances.length - 1);
      g.instances.splice(activeIdx, 1);
      g.activeInstanceIdx = Math.min(activeIdx, g.instances.length - 1);
      g.strokes = g.instances[0].strokes;
      g.isCompleted = g.instances.some(it => it.strokes && it.strokes.length > 0);
      g.updatedAt = new Date().toISOString();
      proj.updatedAt = g.updatedAt;
      saveState(true);
      rebuildBase();
      updateChrome();
    });

    rebuildBase();
    updateChrome();
  }

  function renderStudioPage(main) {
    const t = I18N[state.lang];
    const proj = getActiveProject();
    const cellW = state.cellWidth, cellH = Math.round(cellW * 1.25);
    const filtered = CHARACTER_SET.filter(c => {
      if (c.category !== state.category) return false;
      const done = getValidInstances(proj.glyphs[c.codepoint]).length > 0;
      if (state.filterMode === 'todo') return !done;
      if (state.filterMode === 'done') return done;
      return true;
    });

    main.innerHTML = `
      <div class="app-page app-page-studio max-w-6xl mx-auto space-y-4">
        <div class="page-header-card flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 class="text-2xl font-semibold tracking-tight">${t.studio_title}</h1>
            <p class="text-xs text-[#6E6E73] mt-1">${t.studio_sub}</p>
          </div>
          <div class="flex items-center gap-2 text-xs">
            <button id="togglePalmBtn" type="button" class="px-3 py-1.5 rounded-xl border ${state.inputMode === 'pencil_only' ? 'bg-[#1D1D1F] text-white border-[#1D1D1F]' : 'bg-white border-[#E5E5EA]'}">
              ${state.inputMode === 'pencil_only' ? 'Apple Pencil Only' : 'Pen + Touch'}
            </button>
          </div>
        </div>

        <div class="studio-toolbar sticky top-0 z-20 bg-white/95 backdrop-blur rounded-2xl border border-[#E5E5EA] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div class="flex flex-wrap gap-1">
            ${CATEGORIES.map(cat => `<button type="button" data-cat="${cat.id}" class="px-3 py-1.5 rounded-xl text-xs font-medium ${state.category === cat.id ? 'bg-[#1D1D1F] text-white' : 'text-[#424245] hover:bg-[#F2F2F7]'}">${cat[state.lang]}</button>`).join('')}
          </div>
          <div class="flex flex-wrap items-center gap-3 text-xs">
            <div class="inline-flex rounded-xl bg-[#F5F5F7] p-0.5">
              ${['all', 'todo', 'done'].map(f => `<button type="button" data-filter="${f}" class="px-2.5 py-1 rounded-lg font-medium ${state.filterMode === f ? 'bg-white text-[#1D1D1F] shadow-sm' : 'text-[#6E6E73]'}">${f === 'all' ? (state.lang === 'th' ? 'ทั้งหมด' : 'All') : f === 'todo' ? (state.lang === 'th' ? 'ยังไม่เขียน' : 'Todo') : (state.lang === 'th' ? 'เขียนแล้ว' : 'Done')}</button>`).join('')}
            </div>
            <label class="flex items-center gap-1.5 text-[#6E6E73]">
              <span>${state.lang === 'th' ? 'หัวปากกา' : 'Pen'} <strong id="studioPenLbl">${(proj.strokeWidth || 3.2).toFixed(1)}px</strong></span>
              <input id="studioPenSlider" type="range" min="1.5" max="6.5" step="0.2" value="${proj.strokeWidth || 3.2}" class="w-20" />
            </label>
            <label class="flex items-center gap-1.5 text-[#6E6E73]">
              <span>${state.lang === 'th' ? 'ขนาดช่อง' : 'Cell'} <strong id="studioCellWidthLbl">${cellW}px</strong></span>
              <input id="studioCellWidth" type="range" min="64" max="160" step="8" value="${cellW}" class="w-20" />
            </label>
            <label class="inline-flex items-center gap-1.5 text-[#6E6E73]">
              <input id="toggleCenterGuide" type="checkbox" ${state.showCenterGuide ? 'checked' : ''} />
              <span>${state.lang === 'th' ? 'เส้นกลาง' : 'Center guide'}</span>
            </label>
            <label class="inline-flex items-center gap-1.5 text-[#6E6E73]">
              <input id="toggleGhostChar" type="checkbox" ${state.showGhostChar ? 'checked' : ''} />
              <span>${state.lang === 'th' ? 'ตัวอักษรจาง' : 'Ghost character'}</span>
            </label>
          </div>
        </div>

        <div id="charGrid" class="studio-glyph-grid"></div>
      </div>
    `;

    const grid = document.getElementById('charGrid');
    if (filtered.length === 0) {
      grid.innerHTML = `<div class="w-full p-10 text-center rounded-2xl bg-white border border-[#E5E5EA] text-sm text-[#6E6E73]">${state.lang === 'th' ? 'ไม่มีอักขระในตัวกรองนี้' : 'No glyphs match filter'}</div>`;
    } else {
      filtered.forEach(spec => {
        const g = proj.glyphs[spec.codepoint];
        const instCount = g && g.instances ? g.instances.length : 1;
        const activeIdx = g ? (g.activeInstanceIdx || 0) : 0;
        const card = document.createElement('div');
        card.className = 'studio-glyph-card rounded-2xl bg-white border border-[#E5E5EA] flex flex-col items-center p-2.5';
        card.innerHTML = `
          <div class="w-full flex items-center justify-between gap-1 mb-1.5 px-1">
            <span class="text-sm font-medium">${escapeHtml(spec.isCombining ? '◌' + spec.char : spec.char)}</span>
            <span data-badge class="w-2 h-2 rounded-full bg-[#E5E5EA]"></span>
          </div>
          <canvas class="studio-canvas rounded-xl bg-[#FAFAFC] border border-[#ECECF0] cursor-crosshair" style="width:${cellW}px;height:${cellH}px;"></canvas>
          <div class="w-full flex items-center justify-between mt-1.5 px-0.5 text-[10px]">
            <div class="flex items-center gap-1">
              <button type="button" data-next-var class="px-1.5 py-0.5 rounded bg-[#F5F5F7] hover:bg-[#E5E5EA] font-medium" title="สลับรูปแบบลายมือ"><span data-var-label>${activeIdx + 1}/${instCount}</span></button>
              <button type="button" data-add-var class="px-1.5 py-0.5 rounded bg-[#F5F5F7] hover:bg-[#E5E5EA] font-medium" title="เพิ่มแบบลายมือ">+</button>
              <button type="button" data-del-var class="p-1 rounded text-[#8E8E93] hover:text-red-600 hover:bg-[#F2F2F7] disabled:opacity-25" title="${state.lang === 'th' ? 'ลบแบบที่เลือก' : 'Delete selected variation'}" aria-label="${state.lang === 'th' ? 'ลบแบบที่เลือก' : 'Delete selected variation'}">
                <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
              </button>
            </div>
            <div class="flex items-center gap-1">
              <button type="button" data-undo class="p-1 rounded text-[#8E8E93] hover:text-[#1D1D1F] hover:bg-[#F2F2F7] disabled:opacity-25" title="${state.lang === 'th' ? 'ย้อนกลับหนึ่งเส้น' : 'Undo last stroke'}" aria-label="${state.lang === 'th' ? 'ย้อนกลับหนึ่งเส้น' : 'Undo last stroke'}">
                <i data-lucide="undo-2" class="w-3.5 h-3.5"></i>
              </button>
              <button type="button" data-clear class="p-1 rounded text-[#8E8E93] hover:text-red-600 hover:bg-[#F2F2F7] disabled:opacity-25" title="${state.lang === 'th' ? 'ล้างทั้งหมด' : 'Clear all'}" aria-label="${state.lang === 'th' ? 'ล้างทั้งหมด' : 'Clear all'}">
                <i data-lucide="rotate-ccw" class="w-3.5 h-3.5"></i>
              </button>
            </div>
          </div>
        `;
        grid.appendChild(card);
        attachStudioCellEvents(card, card.querySelector('canvas'), spec);
      });
    }

    main.querySelectorAll('[data-cat]').forEach(b => b.addEventListener('click', () => {
      state.category = b.getAttribute('data-cat'); saveState(true); renderAll();
    }));
    main.querySelectorAll('[data-filter]').forEach(b => b.addEventListener('click', () => {
      state.filterMode = b.getAttribute('data-filter'); saveState(true); renderAll();
    }));
    document.getElementById('togglePalmBtn').addEventListener('click', () => {
      state.inputMode = state.inputMode === 'pencil_only' ? 'finger_drawing' : 'pencil_only';
      saveState(true); renderAll();
    });
    const penSlider = document.getElementById('studioPenSlider');
    penSlider.addEventListener('input', (e) => {
      proj.strokeWidth = Number(e.target.value);
      document.getElementById('studioPenLbl').textContent = proj.strokeWidth.toFixed(1) + 'px';
    });
    penSlider.addEventListener('change', () => {
      Object.values(proj.glyphs || {}).forEach(g => {
        (g.instances || []).forEach(it => (it.strokes || []).forEach(st => { st.width = proj.strokeWidth; }));
      });
      saveState(true); renderAll();
    });
    const cellWidthSlider = document.getElementById('studioCellWidth');
    cellWidthSlider.addEventListener('input', (e) => {
      document.getElementById('studioCellWidthLbl').textContent = Number(e.target.value) + 'px';
    });
    cellWidthSlider.addEventListener('change', (e) => {
      state.cellWidth = Number(e.target.value);
      saveState(true);
      renderAllPreservingScroll();
    });
    document.getElementById('toggleCenterGuide').addEventListener('change', (e) => {
      state.showCenterGuide = e.target.checked;
      saveState(true);
      renderAllPreservingScroll();
    });
    document.getElementById('toggleGhostChar').addEventListener('change', (e) => {
      state.showGhostChar = e.target.checked;
      saveState(true);
      renderAllPreservingScroll();
    });
  }

  // --- Library Page (Create, Mix, JSON Import/Export) ---
  function exportProjectJson(proj) {
    const drawn = Object.values(proj.glyphs || {}).filter(g => getValidInstances(g).length > 0);
    const payload = {
      family_name: proj.familyName || proj.name,
      name: proj.name,
      strokeWidth: proj.strokeWidth || 3.2,
      glyphs: drawn.map(g => {
        const valid = getValidInstances(g);
        return {
          codepoint: g.codepoint,
          character: g.character,
          category: g.category,
          canvas_width: g.canvasWidth || 96,
          canvas_height: g.canvasHeight || 120,
          strokes: valid[0].strokes,
          alternate_strokes: valid.slice(1).map(v => v.strokes)
        };
      })
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${(proj.familyName || proj.name || 'handscript').replace(/[^A-Za-z0-9_-]+/g, '_')}.json`;
    a.click();
    showToast(state.lang === 'th' ? `ส่งออก ${a.download} แล้ว` : `Exported ${a.download}`);
  }

  function renderLibraryPage(main) {
    const t = I18N[state.lang];
    main.innerHTML = `
      <div class="app-page app-page-library max-w-5xl mx-auto space-y-5">
        <div class="page-header-card flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 class="text-2xl font-semibold tracking-tight">${t.library_title}</h1>
            <p class="text-xs text-[#6E6E73] mt-1">${t.library_sub}</p>
          </div>
          <div class="flex flex-wrap items-center gap-2 text-xs">
            <label class="cursor-pointer inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-[#E5E5EA] hover:border-[#1D1D1F] font-medium">
              <i data-lucide="upload" class="w-3.5 h-3.5"></i>
              <span>${state.lang === 'th' ? 'นำเข้า .JSON' : 'Import .JSON'}</span>
              <input id="importJsonInput" type="file" accept=".json,application/json" class="hidden" />
            </label>
            <button id="newFontBtn" type="button" class="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1D1D1F] text-white hover:bg-black font-medium">
              <i data-lucide="plus" class="w-3.5 h-3.5"></i>
              <span>${state.lang === 'th' ? 'สร้างชุดลายมือใหม่' : 'New Font Set'}</span>
            </button>
          </div>
        </div>

        <div class="library-grid grid grid-cols-1 md:grid-cols-2 gap-4">
          <div class="library-card random-font-card bg-white rounded-2xl border ${!state.activeProjectId ? 'border-[#1D1D1F] ring-2 ring-black/5' : 'border-[#E5E5EA]'} p-5 space-y-4">
            <div>
              <div class="font-semibold text-base">${state.lang === 'th' ? 'สุ่มฟอนต์' : 'Random fonts'}</div>
              <div class="text-xs text-[#6E6E73] mt-0.5">${state.lang === 'th' ? 'สุ่มเลือกอักขระจากทุกชุดลายมือที่มี' : 'Randomly choose glyphs from all available handwriting sets.'}</div>
            </div>
            <button type="button" data-random-font class="px-3 py-1.5 rounded-xl ${!state.activeProjectId ? 'bg-[#1D1D1F] text-white font-medium' : 'border border-[#E5E5EA] hover:bg-[#F5F5F7]'}">
              ${!state.activeProjectId ? (state.lang === 'th' ? 'กำลังใช้งาน' : 'Active') : (state.lang === 'th' ? 'ใช้การสุ่มฟอนต์' : 'Use random fonts')}
            </button>
          </div>
          ${state.projects.map(p => {
            const isActive = p.id === state.activeProjectId;
            const isMixed = state.mixProjectIds.includes(p.id);
            const doneCount = Object.values(p.glyphs || {}).filter(g => getValidInstances(g).length > 0).length;
            return `
              <div class="library-card project-card bg-white rounded-2xl border ${isActive ? 'border-[#1D1D1F] ring-2 ring-black/5' : 'border-[#E5E5EA]'} p-5 space-y-4">
                <div class="flex items-start justify-between gap-3">
                  <div>
                    <div class="font-semibold text-base">${escapeHtml(p.name)}</div>
                    <div class="text-xs text-[#6E6E73] mt-0.5">${doneCount} / ${CHARACTER_SET.length} ${state.lang === 'th' ? 'อักขระ' : 'glyphs'} · ${(p.strokeWidth || 3.2).toFixed(1)}px</div>
                  </div>
                  ${isActive ? `<span class="px-2.5 py-0.5 rounded-full bg-[#1D1D1F] text-white text-[11px] font-medium">${state.lang === 'th' ? 'กำลังใช้งาน' : 'Active'}</span>` : ''}
                </div>
                <div class="flex flex-wrap items-center gap-2 text-xs">
                  ${!isActive ? `<button type="button" data-use-proj="${escapeHtml(p.id)}" class="px-3 py-1.5 rounded-xl bg-[#1D1D1F] text-white font-medium">${state.lang === 'th' ? 'ใช้ชุดนี้' : 'Set Active'}</button>` : ''}
                  ${isActive ? `<button type="button" data-toggle-random class="px-3 py-1.5 rounded-xl border border-[#E5E5EA] hover:bg-[#F5F5F7]">${state.lang === 'th' ? 'สลับเป็นสุ่มฟอนต์' : 'Switch to random'}</button>` : ''}
                  <button type="button" data-edit-proj="${escapeHtml(p.id)}" class="px-3 py-1.5 rounded-xl border border-[#E5E5EA] hover:bg-[#F5F5F7]">${state.lang === 'th' ? 'วาดตัวอักษร' : 'Edit Glyphs'}</button>
                  <button type="button" data-export-proj="${escapeHtml(p.id)}" class="px-3 py-1.5 rounded-xl border border-[#E5E5EA] hover:bg-[#F5F5F7]">.JSON</button>
                  ${!isActive ? `<button type="button" data-mix-proj="${escapeHtml(p.id)}" class="px-3 py-1.5 rounded-xl border ${isMixed ? 'border-[#1D1D1F] bg-[#F5F5F7] font-medium' : 'border-[#E5E5EA]'}">${isMixed ? '✓ ผสมแล้ว' : '+ ผสมชุดนี้'}</button>` : ''}
                  ${state.projects.length > 1 ? `<button type="button" data-del-proj="${escapeHtml(p.id)}" class="px-2.5 py-1.5 rounded-xl text-red-600 hover:bg-red-50 ml-auto">${state.lang === 'th' ? 'ลบ' : 'Delete'}</button>` : ''}
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;

    document.getElementById('newFontBtn').addEventListener('click', () => {
      const idx = state.projects.length + 1;
      const proj = createEmptyProject(state.lang === 'th' ? `ลายมือของฉัน 0${idx}` : `MyHandwriting 0${idx}`, `HandScript${idx}`);
      state.projects.unshift(proj);
      state.activeProjectId = proj.id;
      state.mixProjectIds = [];
      state.tab = 'studio';
      saveState(true); renderAll();
    });

    document.getElementById('importJsonInput').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const data = JSON.parse(await file.text());
        const proj = createEmptyProject(data.name || file.name.replace(/\.json$/i, ''), data.family_name || 'ImportedHand');
        proj.strokeWidth = Number(data.strokeWidth) || 3.2;
        (data.glyphs || []).forEach(g => {
          const cp = Number(g.codepoint);
          if (!cp) return;
          const insts = [];
          if (Array.isArray(g.strokes) && g.strokes.length > 0) insts.push({ id: `imp_${cp}_0`, strokes: g.strokes });
          (g.alternate_strokes || []).forEach((st, idx) => {
            if (Array.isArray(st) && st.length > 0) insts.push({ id: `imp_${cp}_${idx + 1}`, strokes: st });
          });
          if (insts.length > 0) {
            proj.glyphs[cp] = {
              codepoint: cp,
              character: g.character || String.fromCodePoint(cp),
              category: g.category || 'thai_consonants',
              canvasWidth: g.canvas_width || 96,
              canvasHeight: g.canvas_height || 120,
              strokes: insts[0].strokes,
              instances: insts,
              activeInstanceIdx: 0,
              isCompleted: true
            };
          }
        });
        state.projects.unshift(proj);
        state.activeProjectId = proj.id;
        state.mixProjectIds = [];
        saveState(true); renderAll();
        showToast(state.lang === 'th' ? `นำเข้า "${proj.name}" แล้ว` : `Imported "${proj.name}"`);
      } catch (_) {
        showToast(state.lang === 'th' ? 'ไฟล์ JSON ไม่ถูกต้อง' : 'Invalid JSON file');
      }
    });

    main.querySelector('[data-random-font]').addEventListener('click', () => {
      state.activeProjectId = null;
      state.mixProjectIds = [];
      saveState(true); renderAll();
    });
    main.querySelectorAll('[data-toggle-random]').forEach(b => b.addEventListener('click', () => {
      state.activeProjectId = null;
      state.mixProjectIds = [];
      saveState(true); renderAll();
    }));
    main.querySelectorAll('[data-use-proj]').forEach(b => b.addEventListener('click', () => {
      state.activeProjectId = b.getAttribute('data-use-proj');
      state.mixProjectIds = [];
      saveState(true); renderAll();
    }));
    main.querySelectorAll('[data-edit-proj]').forEach(b => b.addEventListener('click', () => {
      state.activeProjectId = b.getAttribute('data-edit-proj');
      state.mixProjectIds = [];
      state.tab = 'studio';
      saveState(true); renderAll();
    }));
    main.querySelectorAll('[data-export-proj]').forEach(b => b.addEventListener('click', () => {
      const p = state.projects.find(x => x.id === b.getAttribute('data-export-proj'));
      if (p) exportProjectJson(p);
    }));
    main.querySelectorAll('[data-mix-proj]').forEach(b => b.addEventListener('click', () => {
      const id = b.getAttribute('data-mix-proj');
      if (state.mixProjectIds.includes(id)) state.mixProjectIds = state.mixProjectIds.filter(x => x !== id);
      else state.mixProjectIds.push(id);
      saveState(true); renderAll();
    }));
    main.querySelectorAll('[data-del-proj]').forEach(b => b.addEventListener('click', () => {
      const id = b.getAttribute('data-del-proj');
      const project = state.projects.find(item => item.id === id);
      if (!project) return;
      const confirmed = window.confirm(state.lang === 'th'
        ? `ต้องการลบชุดลายมือ "${project.name}" ใช่หรือไม่? การลบนี้ย้อนกลับไม่ได้`
        : `Delete the handwriting set "${project.name}"? This cannot be undone.`);
      if (!confirmed) return;
      state.projects = state.projects.filter(x => x.id !== id);
      state.mixProjectIds = state.mixProjectIds.filter(x => x !== id);
      if (state.activeProjectId === id && state.projects[0]) state.activeProjectId = state.projects[0].id;
      saveState(true); renderAll();
    }));
  }

  function renderAll() {
    const scrollState = captureWorkspaceScroll();
    document.body.classList.toggle('studio-no-select', state.tab === 'studio');
    const t = I18N[state.lang];
    document.querySelectorAll('[data-i18n]').forEach(el => {
      const k = el.getAttribute('data-i18n');
      if (t[k]) el.textContent = t[k];
    });
    setStorageStatus(currentStorageStatus);

    document.querySelectorAll('.nav-btn').forEach(btn => {
      btn.classList.toggle('is-active', btn.getAttribute('data-nav') === state.tab);
    });

    const sideFont = document.getElementById('sidebarActiveFont');
    if (sideFont) sideFont.textContent = getFontSelectionLabel();
    const documentName = document.getElementById('topDocumentName');
    if (documentName) {
      documentName.textContent = annotateDoc.name || (state.tab === 'preview' ? 'พิมพ์ลายมือ' : state.tab === 'studio' ? 'สตูดิโอตัวอักษร' : state.tab === 'library' ? 'คลังฟอนต์' : 'สมุดโน้ตใหม่');
    }
    const toolDock = document.getElementById('toolDock');
    if (toolDock) toolDock.hidden = state.tab !== 'annotate';
    const pageCountLabel = document.getElementById('pageCountLabel');
    if (pageCountLabel) {
      const pageCount = getAnnotatePageSpecs().length;
      workspaceState.activePage = Math.min(workspaceState.activePage, pageCount);
      pageCountLabel.textContent = `หน้า ${workspaceState.activePage} / ${pageCount}`;
    }
    const dockSize = document.getElementById('dockSize');
    if (dockSize) {
      dockSize.value = getSelectedBox()?.fontSize || state.previewSize;
      document.getElementById('dockSizeLabel').textContent = `ขนาด ${dockSize.value}`;
    }
    const dockVariation = document.getElementById('dockVariation');
    if (dockVariation) {
      dockVariation.value = state.variation.intensity;
      document.getElementById('dockVariationLabel').textContent = `ความต่าง ${state.variation.intensity}%`;
    }
    const dockPaper = document.getElementById('dockPaperStyle');
    if (dockPaper) dockPaper.value = state.paperStyle;
    const dockInk = document.getElementById('dockInkColor');
    if (dockInk) dockInk.value = getSelectedBox()?.color || state.previewTextColor;
    const dockHighlight = document.getElementById('dockHighlightColor');
    if (dockHighlight) dockHighlight.value = getSelectedBox()?.highlightColor || state.previewHighlightColor;
    updateHistoryButtons();
    updateGeminiStatus();

    const main = document.getElementById('mainContent');
    if (state.tab === 'annotate') renderAnnotatePage(main);
    else if (state.tab === 'studio') renderStudioPage(main);
    else if (state.tab === 'library') renderLibraryPage(main);
    else renderPreviewPage(main);
    restoreWorkspaceScroll(scrollState);
  }

  function captureWorkspaceScroll() {
    const stage = document.getElementById('annotateStageList');
    const main = document.getElementById('mainContent');
    return {
      stageTop: stage?.scrollTop || 0,
      stageLeft: stage?.scrollLeft || 0,
      mainTop: main?.scrollTop || 0,
      mainLeft: main?.scrollLeft || 0,
      windowX: window.scrollX,
      windowY: window.scrollY
    };
  }

  function restoreWorkspaceScroll(scrollState) {
    if (!scrollState) return;
    requestAnimationFrame(() => {
      const stage = document.getElementById('annotateStageList');
      const main = document.getElementById('mainContent');
      if (stage) {
        stage.scrollTop = scrollState.stageTop;
        stage.scrollLeft = scrollState.stageLeft;
      }
      if (main) {
        main.scrollTop = scrollState.mainTop;
        main.scrollLeft = scrollState.mainLeft;
      }
      if (window.scrollY !== scrollState.windowY || window.scrollX !== scrollState.windowX) {
        window.scrollTo(scrollState.windowX, scrollState.windowY);
      }
    });
  }

  function renderAllPreservingScroll() {
    const scrollState = captureWorkspaceScroll();
    renderAll();
    restoreWorkspaceScroll(scrollState);
  }

  function getAiSourceText() {
    if (state.tab === 'annotate') {
      return getSelectedBox()?.text || '';
    }
    if (state.tab === 'preview') return document.getElementById('previewInput')?.value || '';
    return '';
  }

  function applyGeminiOutput(action, output) {
    if (state.tab === 'preview') {
      const input = document.getElementById('previewInput');
      if (!input) return;
      input.value = action === 'append'
        ? `${input.value.trimEnd()}${input.value.trim() ? '\n' : ''}${output}`
        : output;
      state.previewText = input.value;
      saveState(false);
      renderPreviewCanvas(document.getElementById('previewCanvas'));
      showToast(action === 'append' ? 'ต่อท้ายข้อความแล้ว' : 'แทนที่ข้อความแล้ว');
      return;
    }

    let box = getSelectedBox();
    if (action === 'new-box' || !box) {
      box = createAnnotateBox(1, 0.12, 0.18);
    } else {
      pushHistorySnapshot(createWorkspaceSnapshot());
    }
    box.text = action === 'append' && box.text
      ? `${box.text.trimEnd()}\n${output}`
      : output;
    saveState(true);
    renderAll();
    showToast(action === 'new-box' ? 'วางเป็นกล่องข้อความใหม่แล้ว' : action === 'append' ? 'ต่อท้ายข้อความแล้ว' : 'แทนที่ข้อความแล้ว');
  }

  function setGeminiWidgetVisibility(visible) {
    const widget = document.getElementById('geminiWidget');
    const edgeTab = document.getElementById('geminiEdgeTab');
    if (!widget || !edgeTab) return;
    widget.classList.toggle('hidden', !visible);
    edgeTab.classList.toggle('hidden', visible || !workspaceState.aiDocked);
  }

  function dockGeminiWidget(side) {
    workspaceState.aiDocked = side;
    const widget = document.getElementById('geminiWidget');
    const edgeTab = document.getElementById('geminiEdgeTab');
    if (!widget || !edgeTab) return;
    widget.classList.add('hidden');
    edgeTab.classList.remove('hidden');
    edgeTab.classList.toggle('is-left', side === 'left');
    edgeTab.classList.toggle('is-right', side === 'right');
  }

  function bindGeminiWidget() {
    if (document.getElementById('geminiWidget')?.dataset.bound === 'true') return;

    const widget = document.getElementById('geminiWidget');
    const header = document.getElementById('geminiWidgetHeader');
    const trigger = document.getElementById('geminiTriggerBtn');
    const edgeTab = document.getElementById('geminiEdgeTab');
    const messages = document.getElementById('geminiChatMessages');
    const input = document.getElementById('geminiChatInput');
    const attachmentInput = document.getElementById('geminiAttachmentInput');
    const attachmentChip = document.getElementById('geminiAttachmentChip');
    const attachmentLabel = document.getElementById('geminiAttachmentLabel');
    const sendButton = document.getElementById('geminiSendBtn');
    const closeButton = document.getElementById('closeGeminiWidgetBtn');
    const dockButton = document.getElementById('dockGeminiBtn');
    const removeAttachmentButton = document.getElementById('removeGeminiAttachmentBtn');
    const requiredElements = {
      widget,
      header,
      trigger,
      edgeTab,
      messages,
      input,
      attachmentInput,
      attachmentChip,
      attachmentLabel,
      sendButton,
      closeButton,
      dockButton,
      removeAttachmentButton
    };
    const missingId = Object.entries(requiredElements).find(([, element]) => !element)?.[0];
    if (missingId) throw new Error(`Gemini widget element is missing: ${missingId}`);

    const attachmentType = attachment => attachment?.mimeType === 'application/pdf'
      ? 'PDF'
      : attachment?.mimeType === 'image/png' ? 'PNG' : 'JPG';
    const escapeChatText = value => escapeHtml(value).replace(/\n/g, '<br>');

    function scrollChatToBottom() {
      requestAnimationFrame(() => { messages.scrollTop = messages.scrollHeight; });
    }

    function renderChatMessages() {
      if (!workspaceState.chatHistory.length) {
        messages.innerHTML = '<div class="gemini-chat-empty">ถาม Gemini เกี่ยวกับข้อความ PDF หรือรูปภาพได้เลย</div>';
        return;
      }
      messages.innerHTML = workspaceState.chatHistory.map((turn, index) => {
        const badge = turn.attachment ? `<span class="gemini-message-file">${attachmentType(turn.attachment)}</span>` : '';
        const actions = turn.role === 'assistant'
          ? `<div class="gemini-message-actions">
              <button type="button" data-chat-action="replace" data-message-index="${index}">แทนที่ในกล่องที่เลือก</button>
              <button type="button" data-chat-action="append" data-message-index="${index}">ต่อท้าย</button>
              <button type="button" data-chat-action="new-box" data-message-index="${index}">วางเป็นกล่องใหม่</button>
            </div>`
          : '';
        const roleClass = turn.role === 'error' ? 'error' : turn.role;
        return `<div class="gemini-chat-message gemini-chat-${roleClass}">
          <div class="gemini-message-bubble">${badge}<div>${escapeChatText(turn.text)}</div>${actions}</div>
        </div>`;
      }).join('');
      messages.querySelectorAll('[data-chat-action]').forEach(button => {
        button.addEventListener('click', () => {
          const turn = workspaceState.chatHistory[Number(button.dataset.messageIndex)];
          if (turn?.role === 'assistant') applyGeminiOutput(button.dataset.chatAction, turn.text);
        });
      });
      scrollChatToBottom();
    }

    function addChatError(message) {
      const detail = String(message || 'เกิดข้อผิดพลาดที่ไม่ทราบสาเหตุ');
      workspaceState.chatHistory.push({ role: 'error', text: `เกิดข้อผิดพลาด: ${detail}` });
      renderChatMessages();
      showToast(detail);
    }

    function renderAttachment() {
      const attachment = workspaceState.chatAttachment;
      attachmentChip.classList.toggle('hidden', !attachment);
      if (attachment) {
        attachmentLabel.textContent = `${attachmentType(attachment)} · ${attachment.name} · ${formatFileSize(attachment.size)}`;
      }
    }

    function setChatLoading(loading) {
      isAiLoading = loading;
      sendButton.disabled = loading;
      sendButton.textContent = loading ? '...' : 'ส่ง';
      const existing = messages.querySelector('.gemini-typing');
      if (loading && !existing) {
        messages.insertAdjacentHTML('beforeend', '<div class="gemini-chat-message gemini-chat-assistant"><div class="gemini-message-bubble gemini-typing"><span></span><span></span><span></span></div></div>');
        scrollChatToBottom();
      } else if (!loading && existing) {
        existing.parentElement.remove();
      }
    }

    async function sendChatMessage() {
      const text = input.value.trim();
      const attachment = workspaceState.chatAttachment;
      if (!text && !attachment) return;
      if (!getGeminiApiKey()) {
        addChatError('กรุณาตั้งค่า Gemini API Key ก่อนใช้งาน');
        openGeminiSettings();
        return;
      }
      if (isAiLoading) return;
      workspaceState.chatHistory.push({ role: 'user', text: text || 'วิเคราะห์ไฟล์แนบนี้', attachment });
      input.value = '';
      input.style.height = '';
      workspaceState.chatAttachment = null;
      attachmentInput.value = '';
      renderAttachment();
      renderChatMessages();
      try {
        setChatLoading(true);
        const reply = await generateGeminiContent({
          prompt: `${text || 'วิเคราะห์ไฟล์แนบนี้'}\nตอบเป็นภาษาไทยและจัดรูปแบบให้อ่านง่าย`,
          attachment,
          history: workspaceState.chatHistory.slice(0, -1)
        });
        workspaceState.chatHistory.push({ role: 'assistant', text: reply });
        renderChatMessages();
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        addChatError(detail);
      } finally {
        setChatLoading(false);
      }
    }

    addSafeListener(trigger, 'click', () => {
      workspaceState.aiDocked = null;
      edgeTab.classList.add('hidden');
      setGeminiWidgetVisibility(widget.classList.contains('hidden'));
    });
    addSafeListener(closeButton, 'click', () => setGeminiWidgetVisibility(false));
    addSafeListener(dockButton, 'click', () => {
      const rect = widget.getBoundingClientRect();
      dockGeminiWidget(rect.left + rect.width / 2 < window.innerWidth / 2 ? 'left' : 'right');
    });
    addSafeListener(edgeTab, 'click', () => {
      workspaceState.aiDocked = null;
      edgeTab.classList.add('hidden');
      setGeminiWidgetVisibility(true);
    });

    addSafeListener(attachmentInput, 'change', async event => {
      const file = event.target.files?.[0];
      if (!file) return;
      const mimeType = getAttachmentMimeType(file);
      if (!mimeType) {
        event.target.value = '';
        addChatError('กรุณาเลือกไฟล์ PDF, PNG หรือ JPG/JPEG เท่านั้น');
        return;
      }
      if (file.size > GEMINI_ATTACHMENT_MAX_BYTES) {
        event.target.value = '';
        addChatError(`ไฟล์ต้องไม่เกิน ${GEMINI_ATTACHMENT_MAX_BYTES / (1024 * 1024)} MB`);
        return;
      }
      try {
        workspaceState.chatAttachment = {
          name: file.name,
          size: file.size,
          mimeType,
          base64: await fileToBase64(file)
        };
        renderAttachment();
        showToast(`แนบไฟล์ ${mimeType === 'application/pdf' ? 'PDF' : mimeType === 'image/png' ? 'PNG' : 'JPG/JPEG'} แล้ว`);
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        addChatError(detail);
      }
    });
    addSafeListener(removeAttachmentButton, 'click', () => {
      workspaceState.chatAttachment = null;
      attachmentInput.value = '';
      renderAttachment();
    });
    addSafeListener(sendButton, 'click', sendChatMessage);
    addSafeListener(input, 'input', () => {
      input.style.height = 'auto';
      input.style.height = `${Math.min(input.scrollHeight, 96)}px`;
    });
    addSafeListener(input, 'keydown', event => {
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        sendChatMessage();
      }
    });

    let dragging = false;
    let offsetX = 0;
    let offsetY = 0;
    addSafeListener(header, 'pointerdown', event => {
      if (event.target.closest('button')) return;
      dragging = true;
      const rect = widget.getBoundingClientRect();
      offsetX = event.clientX - rect.left;
      offsetY = event.clientY - rect.top;
      header.setPointerCapture(event.pointerId);
    });
    addSafeListener(header, 'pointermove', event => {
      if (!dragging) return;
      const left = Math.max(8, Math.min(window.innerWidth - widget.offsetWidth - 8, event.clientX - offsetX));
      const top = Math.max(52, Math.min(window.innerHeight - 120, event.clientY - offsetY));
      widget.style.left = `${left}px`;
      widget.style.right = 'auto';
      widget.style.top = `${top}px`;
    });
    const stopDragging = (event) => {
      if (!dragging) return;
      dragging = false;
      const rect = widget.getBoundingClientRect();
      if (rect.left < 70) dockGeminiWidget('left');
      else if (rect.right > window.innerWidth - 70) dockGeminiWidget('right');
      try { header.releasePointerCapture(event.pointerId); } catch {}
    };
    addSafeListener(header, 'pointerup', stopDragging);
    addSafeListener(header, 'pointercancel', stopDragging);
    widget.dataset.bound = 'true';
  }

  function setCanvasZoom(nextZoom) {
    const stage = document.getElementById('annotateStageList');
    const previousZoom = workspaceState.canvasZoom;
    workspaceState.canvasZoom = Math.max(ZOOM.min, Math.min(ZOOM.max, nextZoom));
    const centerX = stage ? (stage.scrollLeft + stage.clientWidth / 2) / previousZoom : 0;
    const centerY = stage ? (stage.scrollTop + stage.clientHeight / 2) / previousZoom : 0;
    const zoomLabel = document.getElementById('zoomResetBtn');
    if (zoomLabel) zoomLabel.textContent = `${Math.round(workspaceState.canvasZoom * 100)}%`;
    if (state.tab === 'annotate') {
      const scrollState = captureWorkspaceScroll();
      renderAll();
      restoreWorkspaceScroll(scrollState);
    }
    const updatedStage = document.getElementById('annotateStageList');
    if (updatedStage) {
      requestAnimationFrame(() => {
        updatedStage.scrollLeft = centerX * workspaceState.canvasZoom - updatedStage.clientWidth / 2;
        updatedStage.scrollTop = centerY * workspaceState.canvasZoom - updatedStage.clientHeight / 2;
      });
    }
  }

  function bindWorkspaceChrome() {
    const bind = (id, type, listener, options) => addSafeListener(document.getElementById(id), type, listener, options);
    document.querySelectorAll('.nav-btn').forEach(button => {
      button.addEventListener('click', () => {
        state.tab = button.dataset.nav;
        saveState(true);
        renderAll();
      });
    });

    document.querySelectorAll('[data-canvas-tool]').forEach(button => {
      button.addEventListener('click', () => {
        workspaceState.canvasTool = button.dataset.canvasTool;
        isPlacingBoxMode = workspaceState.canvasTool === 'text';
        document.querySelectorAll('[data-canvas-tool]').forEach(item => item.classList.toggle('is-active', item === button));
        document.querySelectorAll('.canvas-ink-layer').forEach(canvas => {
          canvas.classList.toggle('is-drawing', ['pen', 'eraser'].includes(workspaceState.canvasTool));
          canvas.classList.toggle('is-erasing', workspaceState.canvasTool === 'eraser');
        });
        if (workspaceState.canvasTool === 'text') showToast('คลิกบนกระดาษเพื่อวางกล่องข้อความ');
      });
    });

    const bindSelectedBoxStyleControl = (elementId, applyValue) => {
      const control = document.getElementById(elementId);
      let transactionStarted = false;
      control.addEventListener('pointerdown', () => {
        transactionStarted = Boolean(getSelectedBox());
        if (transactionStarted) beginHistoryTransaction();
      });
      control.addEventListener('keydown', () => {
        transactionStarted = Boolean(getSelectedBox());
        if (transactionStarted) beginHistoryTransaction();
      });
      control.addEventListener('input', event => {
        const selected = getSelectedBox();
        if (!selected) return;
        applyValue(event.target.value, selected);
        saveState(false);
        if (state.tab === 'annotate' && typeof window.__protoResize === 'function') window.__protoResize();
      });
      control.addEventListener('change', () => {
        if (transactionStarted) commitHistoryTransaction();
        transactionStarted = false;
      });
      control.addEventListener('blur', () => {
        if (transactionStarted) commitHistoryTransaction();
        transactionStarted = false;
      });
    };

    bindSelectedBoxStyleControl('dockInkColor', (value, selected) => {
      state.previewTextColor = value;
      selected.color = value;
    });
    bindSelectedBoxStyleControl('dockHighlightColor', (value, selected) => {
      state.previewHighlightColor = value;
      selected.highlightColor = value;
    });
    bindSelectedBoxStyleControl('dockSize', (value, selected) => {
      const size = Number(value);
      document.getElementById('dockSizeLabel').textContent = `ขนาด ${size}`;
      state.previewSize = size;
      selected.fontSize = size;
    });
    bind('dockVariation', 'input', event => {
      state.variation.intensity = Number(event.target.value);
      document.getElementById('dockVariationLabel').textContent = `ความต่าง ${state.variation.intensity}%`;
      saveState(false);
      if (state.tab === 'preview') renderPreviewCanvas(document.getElementById('previewCanvas'));
    });
    bind('dockPaperStyle', 'change', event => {
      state.paperStyle = event.target.value;
      saveState(true);
      renderAll();
    });
    bind('dockShuffleBtn', 'click', () => {
      state.variation.seed = Math.floor(Math.random() * 90000000) + 10000000;
      saveState(false);
      if (state.tab === 'preview') renderPreviewCanvas(document.getElementById('previewCanvas'));
      else if (state.tab === 'annotate') renderAllPreservingScroll();
    });
    bind('addPageBtn', 'click', () => {
      if (state.tab !== 'annotate') return;
      recordBeforeCanvasChange();
      const pages = getAnnotatePageSpecs();
      const nextPage = { width: A4_PAGE.width, height: A4_PAGE.height, canvas: null };
      if (annotateDoc.pages?.length) annotateDoc.pages.push(nextPage);
      else annotateDoc = { name: '', kind: 'blank', pages: [pages[0], nextPage] };
      workspaceState.activePage = annotateDoc.pages.length;
      saveState(true);
      renderAllPreservingScroll();
      requestAnimationFrame(() => {
        document.querySelector(`[data-page-stage="${workspaceState.activePage}"]`)?.scrollIntoView({
          behavior: 'smooth',
          block: 'center'
        });
      });
    });
    bind('deletePageBtn', 'click', () => {
      if (state.tab !== 'annotate') return;
      const pages = getAnnotatePageSpecs();
      if (pages.length <= 1) {
        recordBeforeCanvasChange();
        annotateDoc = { name: '', kind: 'blank', pages: [], sourceBlob: null };
        state.documentMeta = null;
        state.annotateBoxes = [];
        state.annotateInk = [];
        state.selectedBoxId = null;
        workspaceState.activePage = 1;
        saveState(true);
        saveAnnotateFileToIDB(null).catch(error => reportStartupError('Could not clear document', error));
        renderAllPreservingScroll();
        return;
      }
      recordBeforeCanvasChange();
      const pageNumber = workspaceState.activePage;
      if (annotateDoc.pages?.length) annotateDoc.pages.splice(pageNumber - 1, 1);
      state.annotateBoxes = state.annotateBoxes.filter(box => (box.page || 1) !== pageNumber);
      state.annotateInk = state.annotateInk.filter(stroke => (stroke.page || 1) !== pageNumber);
      state.annotateBoxes.forEach(box => {
        if ((box.page || 1) > pageNumber) box.page -= 1;
      });
      state.annotateInk.forEach(stroke => {
        if ((stroke.page || 1) > pageNumber) stroke.page -= 1;
      });
      workspaceState.activePage = Math.min(pageNumber, getAnnotatePageSpecs().length);
      saveState(true);
      renderAllPreservingScroll();
    });
    bind('dockUndoBtn', 'click', () => {
      undoWorkspace();
    });
    bind('dockRedoBtn', 'click', () => {
      redoWorkspace();
    });

    document.addEventListener('keydown', event => {
      const target = event.target;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target?.isContentEditable) return;
      if ((event.key === 'Delete' || event.key === 'Backspace') && state.tab === 'annotate') {
        const selected = getSelectedBox();
        if (!selected) return;
        event.preventDefault();
        pushHistorySnapshot(createWorkspaceSnapshot());
        state.annotateBoxes = state.annotateBoxes.filter(box => box.id !== selected.id);
        state.selectedBoxId = null;
        saveState(true);
        renderAllPreservingScroll();
        return;
      }
      const modifier = event.ctrlKey || event.metaKey;
      if (!modifier) return;
      if (event.key.toLowerCase() === 'z') {
        event.preventDefault();
        event.shiftKey ? redoWorkspace() : undoWorkspace();
      } else if (event.key.toLowerCase() === 'y') {
        event.preventDefault();
        redoWorkspace();
      }
    });

    bind('zoomOutBtn', 'click', () => setCanvasZoom(workspaceState.canvasZoom - ZOOM.step));
    bind('zoomInBtn', 'click', () => setCanvasZoom(workspaceState.canvasZoom + ZOOM.step));
    bind('zoomResetBtn', 'click', () => setCanvasZoom(1));

    document.addEventListener('wheel', event => {
      if (!event.ctrlKey || state.tab !== 'annotate') return;
      event.preventDefault();
      setCanvasZoom(workspaceState.canvasZoom + (event.deltaY < 0 ? ZOOM.step : -ZOOM.step));
    }, { passive: false });

    bind('topAnnotateFileInput', 'change', async event => {
      const file = event.target.files?.[0];
      if (!file) return;
      recordBeforeCanvasChange();
      try {
        const isPdf = /\.pdf$/i.test(file.name) || file.type === 'application/pdf';
        showToast(`กำลังโหลด ${file.name}...`);
        await loadAnnotateFileBlob(file, file.name, isPdf ? 'pdf' : null, true);
        state.tab = 'annotate';
        renderAll();
        showToast(isPdf ? `โหลด PDF ${file.name} แล้ว` : `นำเข้า ${file.name} เรียบร้อย`);
      } catch (error) {
        showToast(error.message);
      } finally {
        event.target.value = '';
      }
    });

    bind('topExportBtn', 'click', () => {
      if (state.tab === 'annotate') {
        document.getElementById('openExportModalBtn')?.click();
      } else if (state.tab === 'preview') {
        document.getElementById('exportPngBtn')?.click();
      } else {
        showToast('โหมดนี้ไม่มีการส่งออกเอกสาร');
      }
    });
  }

  function openGeminiSettings() {
    const modal = document.getElementById('geminiSettingsModal');
    const input = document.getElementById('geminiApiKeyInput');
    if (!modal || !input) return;
    input.value = getGeminiApiKey();
    input.type = 'password';
    document.getElementById('toggleGeminiKeyBtn').textContent = 'แสดง';
    document.getElementById('geminiSettingsHint').textContent = getGeminiApiKey()
      ? 'Key ถูกเก็บใน localStorage ของอุปกรณ์นี้'
      : 'ใช้รุ่น gemini-2.5-flash ผ่าน Google Gemini API';
    modal.classList.remove('hidden');
    modal.setAttribute('aria-hidden', 'false');
    input.focus();
  }

  function closeGeminiSettings() {
    const modal = document.getElementById('geminiSettingsModal');
    modal?.classList.add('hidden');
    modal?.setAttribute('aria-hidden', 'true');
  }

  function bindGeminiSettings() {
    const modal = document.getElementById('geminiSettingsModal');
    if (modal?.dataset.bound === 'true') return;
    const settingsButton = document.getElementById('geminiSettingsBtn');
    const closeButton = document.getElementById('closeGeminiSettingsBtn');
    const toggleKeyButton = document.getElementById('toggleGeminiKeyBtn');
    const apiKeyInput = document.getElementById('geminiApiKeyInput');
    const saveButton = document.getElementById('saveGeminiKeyBtn');
    const clearButton = document.getElementById('clearGeminiKeyBtn');
    const testButton = document.getElementById('testGeminiKeyBtn');
    const hint = document.getElementById('geminiSettingsHint');
    const requiredElements = {
      modal,
      settingsButton,
      closeButton,
      toggleKeyButton,
      apiKeyInput,
      saveButton,
      clearButton,
      testButton,
      hint
    };
    const missingId = Object.entries(requiredElements).find(([, element]) => !element)?.[0];
    if (missingId) throw new Error(`Gemini settings element is missing: ${missingId}`);

    addSafeListener(settingsButton, 'click', openGeminiSettings);
    addSafeListener(closeButton, 'click', closeGeminiSettings);
    addSafeListener(modal, 'click', (event) => {
      if (event.target === event.currentTarget) closeGeminiSettings();
    });

    addSafeListener(toggleKeyButton, 'click', (event) => {
      const revealing = apiKeyInput.type === 'password';
      apiKeyInput.type = revealing ? 'text' : 'password';
      event.currentTarget.textContent = revealing ? 'ซ่อน' : 'แสดง';
      apiKeyInput.focus();
    });

    addSafeListener(saveButton, 'click', () => {
      const key = apiKeyInput.value.trim();
      if (!key) {
        showToast('กรุณากรอก Gemini API Key');
        return;
      }
      try {
        setGeminiApiKey(key);
        updateGeminiStatus();
        hint.textContent = 'บันทึก API Key เรียบร้อย';
        showToast('บันทึก Gemini API Key แล้ว');
      } catch {
        showToast('ไม่สามารถบันทึก API Key ได้');
      }
    });

    addSafeListener(clearButton, 'click', () => {
      try {
        setGeminiApiKey('');
        apiKeyInput.value = '';
        updateGeminiStatus();
        hint.textContent = 'ลบ API Key แล้ว';
        showToast('ลบ Gemini API Key แล้ว');
      } catch {
        showToast('ไม่สามารถลบ API Key ได้');
      }
    });

    addSafeListener(testButton, 'click', async (event) => {
      const key = apiKeyInput.value.trim();
      if (!key) {
        showToast('กรุณากรอก Gemini API Key ก่อนทดสอบ');
        return;
      }
      const button = event.currentTarget;
      button.disabled = true;
      button.textContent = 'กำลังทดสอบ...';
      try {
        await generateGeminiContent({
          apiKey: key,
          prompt: 'ตอบเพียงคำว่า OK'
        });
        hint.textContent = 'เชื่อมต่อ Gemini สำเร็จ';
        showToast('เชื่อมต่อ Gemini สำเร็จ');
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        hint.textContent = detail;
        showToast(detail);
      } finally {
        button.disabled = false;
        button.textContent = 'ทดสอบการเชื่อมต่อ';
      }
    });

    addSafeListener(document, 'keydown', event => {
      if (event.key === 'Escape' && !modal.classList.contains('hidden')) {
        closeGeminiSettings();
      }
    });
    modal.dataset.bound = 'true';
  }

  try {
    bindWorkspaceChrome();
  } catch (error) {
    reportStartupError('Could not bind workspace controls', error);
  }
  try {
    bindGeminiWidget();
  } catch (error) {
    reportStartupError('Could not initialize Gemini widget', error);
  }
  try {
    bindGeminiSettings();
  } catch (error) {
    reportStartupError('Could not initialize Gemini settings', error);
  }
  try {
    updateGeminiStatus();
  } catch (error) {
    reportStartupError('Could not update Gemini status', error);
  }

  window.addEventListener('resize', () => {
    if ((state.tab === 'preview' || state.tab === 'annotate') && typeof window.__protoResize === 'function') window.__protoResize();
  });

  window.addEventListener('error', event => {
    reportStartupError('Unhandled application error', event.error || event.message);
  });
  window.addEventListener('unhandledrejection', event => {
    reportStartupError('Unhandled promise rejection', event.reason);
  });

  const appShell = document.getElementById('appShell');
  if (appShell) appShell.hidden = false;

  (async () => {
    try {
      await restoreState();
    } catch (error) {
      reportStartupError('Could not restore local application data', error);
    }
    try {
      renderAll();
    } catch (error) {
      reportStartupError('Could not render the workspace', error);
      const main = document.getElementById('mainContent');
      if (main) main.textContent = 'ไม่สามารถโหลดหน้าทำงานได้ กรุณารีเฟรชหน้า';
    }
  })();
})();
