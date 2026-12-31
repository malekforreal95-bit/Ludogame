# LUDO ENGINE — Portable Standalone Architecture

محرك لعبة **Ludo** مستقل بالكامل عن بيئة التطوير أو Google AI Studio، قابل للنقل والتشغيل والدمج داخل أي موقع ويب مستقل (بما في ذلك اللعب المحلي، الذكاء الاصطناعي، الأصوات الحقيقية، والتعدّد الجماعي عبر WebSocket) دون أي مفاتيح API سرية أو خدمات مدفوعة إلزامية.

---

## 1. طبقات المشروع (Decoupled Layers)

| الطبقة | المسار | المسؤولية |
| :--- | :--- | :--- |
| **Game Engine** | `src/engine/` | منطق اللعبة النقي 100% (القواعد، المسارات، النرد، الحركات، الأكل، حماية التكدس، وضع الأسهم، البوتات، الفوز). **لا يعتمد على React أو DOM أو Three.js أو WebSocket.** |
| **Game State** | `src/engine/GameStateManager.ts` + `src/engine/types.ts` | إدارة الحالة غير القابلة للتلف (Immutable)، الأدوار، سجل النتائج المستقلة `availableRolls`، منع التكرار (`actionId`)، والتحقق من الإصدار (`version`). |
| **Game UI** | `src/App.tsx`, `src/components/`, `src/three/`, `src/hooks/` | واجهة اللعب، لوحة اللعب 15×15، النرد ثلاثي الأبعاد، سجل النردات للاعبين الأربعة، الصور، والتجاوب مع الهاتف. |
| **Multiplayer** | `server.ts`, `server/roomManager.ts` | خادم Express + WebSocket (`ws`) لإدارة الغرف الخاصة، المقاعد، إعادة الاتصال، ومزامنة الحالة من جهة الخادم. |
| **Audio** | `src/utils/soundEngine.ts` | مدير المؤثرات الصوتية الحقيقية (CC0) مع التحكم في مستوى صوت النرد والأحجار وكتم الصوت. |
| **Assets** | `public/assets/tokens/`, `public/assets/audio/` | صور الأحجار (20 PNG شفاف لخمسة تصاميم) والملفات الصوتية (MP3). |
| **Config & Skins** | `src/config/assetPaths.ts`, `src/skins/` | تهيئة مسارات الموارد ونقطة اتصال WebSocket لدعم أي نطاق أو مسار فرعي أو CDN، وسجل أشكال النرد والأحجار. |

> **ملاحظة عند التصدير:** المجلد `public/assets/aistudio/` يحتوي فقط على ملفات مرجعية غير مستخدمة أثناء التشغيل ويمكن استبعاده بأمان عند نقل المشروع إلى موقعك.

---

## 2. التشغيل المستقل خارج Google AI Studio

### المتطلبات
- Node.js 20+ (أو أحدث)
- npm (لا توجد مفاتيح API أو حسابات خارجية مطلوبة)

### خطوات التشغيل المحلي
```bash
npm install
npm run dev
```
ثم افتح المتصفح على `http://localhost:3000`.

### التحقق والاختبارات المستقلة
```bash
# فحص الأنواع (TypeScript)
npm run typecheck

# تشغيل اختبار المحرك النقي فقط (يعمل في Node.js بدون متصفح)
npm run test:engine

# تشغيل جميع الاختبارات (المحرك + الواجهة + اللعب الجماعي + قابلية النقل)
npm run test:all
```

### البناء والتشغيل للإنتاج (Production)
```bash
npm run build
NODE_ENV=production npm start
```
يقدم الخادم:
- الواجهة المبنية من مجلد `dist/`
- فحص الصحة: `GET /api/health`
- ملخص غرفة بدعوة: `GET /api/rooms/:inviteCode`
- قناة اللعب الجماعي: `ws(s)://<host>/ws`

---

## 3. متغيرات البيئة الاختيارية (`.env`)

لا يحتاج المحرك إلى أي أسرار أو مفاتيح مدفوعة. المتغيرات التالية اختيارية بالكامل:

```env
PORT=3000
NODE_ENV=production
VITE_ASSET_BASE_URL=""
VITE_WS_URL=""
```

- `VITE_ASSET_BASE_URL`: حدده إذا استضفت مجلدي `tokens/` و`audio/` على CDN أو مسار فرعي (مثال: `https://cdn.example.com/ludo`).
- `VITE_WS_URL`: حدده إذا كان خادم اللعب الجماعي يعمل على نطاق مختلف عن الواجهة (مثال: `wss://api.example.com/ws`).

يمكن أيضاً ضبط المسارات برمجياً داخل موقعك قبل تشغيل الواجهة:

```ts
import { configureEngineEndpoints } from './src/config/assetPaths';

configureEngineEndpoints({
  assetBaseUrl: 'https://cdn.example.com/ludo',
  wsUrl: 'wss://api.example.com/ws',
});
```

---

## 4. طرق الدمج داخل موقعك الإلكتروني

### الخيار أ: استخدام محرك القواعد فقط (Headless — React / Vue / Angular / Vanilla / Node.js)
انسخ مجلد `src/engine/` فقط إلى مشروعك (لا يحتاج أي مكتبات خارجية):

```ts
import {
  createInitialGameState,
  performRollDice,
  performMoveToken,
  getLegalMovesForPlayer,
  chooseBestMoveFromPool,
} from './src/engine/index.ts';

let state = createInitialGameState({
  mode: 'classic',
  ruleSet: 'classic', // أو 'arrow'
  playerCount: 4,
  botDifficulty: 'normal',
  seatAssignments: [
    { id: 'p1', name: 'Red', avatarId: 'malek', color: 'red', isBot: false, isHost: true, connected: true },
    { id: 'p2', name: 'Green', avatarId: 'khaled', color: 'green', isBot: true, isHost: false, connected: true },
    { id: 'p3', name: 'Yellow', avatarId: 'lina', color: 'yellow', isBot: true, isHost: false, connected: true },
    { id: 'p4', name: 'Blue', avatarId: 'nour', color: 'blue', isBot: true, isHost: false, connected: true },
  ],
});

const rolled = performRollDice(state, 'red');
state = rolled.state;

const best = chooseBestMoveFromPool(state, 'hard');
if (best) {
  state = performMoveToken(state, 'red', best.option.tokenId, { rollId: best.rollId }).state;
}
```

### الخيار ب: دمج الواجهة الكاملة كصفحة أو تطبيق مستقل
1. انسخ: `src/`, `public/assets/tokens/`, `public/assets/audio/`, `index.html`, `package.json`, `tsconfig.json`, `vite.config.ts`.
2. شغّل `npm install && npm run build`.
3. ارفع محتويات `dist/` إلى أي استضافة ثابتة للعب المحلي والذكاء الاصطناعي.

### الخيار ج: تشغيل اللعبة كاملة مع اللعب الجماعي المباشر
1. انسخ الملفات المذكورة في الخيار (ب) بالإضافة إلى `server.ts` و`server/roomManager.ts`.
2. شغّل `npm install && npm run build && NODE_ENV=production npm start`.
3. مرّر اتصال `/ws` عبر Reverse Proxy (مثل Nginx أو Cloudflare) مع تفعيل `Upgrade: websocket`.

---

## 5. التوثيق المرجعي الكامل
راجع [`docs/ENGINE_API.md`](./docs/ENGINE_API.md) لتفاصيل جميع الدوال والأنواع وبروتوكول WebSocket وقواعد الأوضاع.
