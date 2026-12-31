# LUDO ENGINE — Firebase Realtime Database Adapter Contract

طبقة الربط المستقلة في `src/sync/` تجهّز **LUDO ENGINE** للاتصال المباشر بنظام **Firebase Realtime Database (RTDB)** و**Firebase Auth** الموجودين بالفعل في موقعك الخارجي، **دون**:

- إنشاء مشروع Firebase جديد.
- تثبيت حزمة `firebase` داخل هذا المستودع أو تكرارها.
- إنشاء WebSocket Server أو الاعتماد على `Express + ws`.
- تعديل إعدادات المصادقة أو قواعد RTDB.
- افتراض أي مسارات (paths) أو أسماء حقول مسبقة داخل قاعدة بياناتك.

> **تنويه مهم:** تم التحقق من عقد الـ Adapter ومنطق فض التعارضات والـ Transactions عبر محاكي RTDB في الذاكرة داخل `tests/syncAdapter.test.ts` فقط. **الربط الفعلي مع Firebase لا يُعدّ مفعّلاً أو مختبَراً بالكامل إلا بعد دمجه مع مثيلَي `db` و`auth` الحقيقيَّين في موقعك واختباره بين لاعبين حقيقيين.**

---

## 1. المتطلبات من الموقع الخارجي (Injected Dependencies)

عند استدعاء `createFirebaseRealtimeAdapter({ db, auth, rtdb, schema })` يمرّر موقعك:

### أ. مثيل المصادقة `auth`
يحتاج الـ Adapter فقط إلى قراءة:
- `auth.currentUser?.uid: string` — معرّف اللاعب الموثَّق الذي يُطابَق مع مقعده عند كل حركة.
- `displayName` / `photoURL` (اختياريان فقط).

### ب. مثيل قاعدة البيانات `db` ودوال SDK (`firebase/database`)
مرّر الدوال من نسختك المثبَّتة مباشرةً (متوافق مع Firebase JS SDK v9 / v10 / v11+):
- `ref`
- `get`
- `set`
- `update`
- `onValue`
- `runTransaction`
- `onDisconnect` *(اختياري — لتحديث حالة الاتصال تلقائياً عند انقطاع الإنترنت)*
- `serverTimestamp` *(اختياري)*

### ج. محوّل المخطط `LudoLobbySchemaMapper`
بما أن الـ Adapter لا يفترض أي مسارات أو أسماء حقول، يوفّر موقعك الدوال التالية:

| الدالة | مطلوبة؟ | الوظيفة |
| :--- | :---: | :--- |
| `getRoomPath(roomId)` | نعم | المسار الفعلي لعقدة الـ Lobby في RTDB |
| `getGameStatePath(roomId)` | نعم | المسار الفعلي لحالة مباراة Ludo (`GameState`) — يمكن أن يكون داخل عقدة الغرفة أو مستقلاً |
| `getPlayerConnectedPath(roomId, playerId)` | لا | مسار حالة الاتصال الفردية لربط `onDisconnect` |
| `getEmojiPath(roomId)` | لا | مسار تفاعلات الإيموجي اللحظية |
| `decodeRoom(rawRoom, roomId)` | نعم | تحويل بيانات غرفتك الخام إلى `SyncRoomSnapshot` |
| `encodeRoom(nextRoom, previousRaw)` | نعم | إعادة كتابة التحديث داخل شكل غرفتك **مع الحفاظ على جميع حقول موقعك الإضافية** |
| `decodeGameState(rawState)` | نعم | قراءة حالة المباراة بصيغة `GameState` |
| `encodeGameState(nextState, previousRaw)` | نعم | حفظ `GameState` داخل RTDB (مع إزالة أي قيم `undefined` تلقائياً) |
| `decodeEmoji` / `encodeEmoji` | لا | إذا فعّلت `getEmojiPath` |

---

## 2. البيانات التي يتبادلها الـ Adapter

### بيانات الغرفة والمقاعد (`SyncRoomSnapshot` / `SyncSeat`)
- الغرفة: `roomId`, `inviteCode?`, `mode` (`'classic' | 'teams'`), `ruleSet` (`'classic' | 'arrow'`), `playerCount` (`2 | 4`), `turnDurationSec`, `status` (`'lobby' | 'playing' | 'finished'`), `hostPlayerId`, `seats`, `gameState`, `version`, `updatedAt`.
- كل مقعد: `seatIndex`, `color` (`'red' | 'yellow' | 'green' | 'blue'`), `team` (`1 | 2`), `playerId`, `name`, `avatarId`, `isHost`, `isBot`, `ready`, `connected`, `autoPlay?`, `diceSkinId?`, `tokenSkinId?`.

### بيانات المباراة (`GameState` من `src/engine/types.ts`)
تُحفَظ بالكامل بصيغة JSON نقية وتشمل:
- الدور الحالي (`currentTurn`, `currentTurnIndex`, `turnNumber`, `phase`)
- مواقع جميع الأحجار وحالة إنهائها (`players[color].tokens`)
- سجل النردات المستقل لكل لاعب (`availableRolls`)
- حالة `AUTO PLAY` المستمرة (`players[color].autoPlay`)
- الإصدار وقائمة العمليات المنفذة لمنع التكرار (`version`, `processedActionIds`)
- نتيجة المباراة (`winnerColor`, `winnerTeam`, `endedAt`)

---

## 3. العمليات المتاحة عبر `LudoSyncAdapter`

- **المزامنة اللحظية:** `subscribeRoom(roomId, { onRoom, onGameState, onEmoji, onError })`، `getRoom(roomId)`
- **إدارة الـ Lobby:** `joinSeat`، `leaveRoom`، `reconnectRoom`، `setReady`، `setConnected`، `startMatch`، `rematch`
- **إدارة المباراة:** `rollDice`، `moveToken`، `ackTripleSixLoss`، `timeoutTurn`، `setAutoPlay`، `updatePlayerSkins`، `sendEmoji`

### منع التعارض وضمان الموثوقية
- **وضع `authorityMode: 'transaction'` (الافتراضي):** ينفذ الـ Adapter تحقق المحرك النقي (`src/engine/`) داخل `runTransaction` الذرية مع:
  - التحقق من هوية المتصل (`auth.currentUser.uid`).
  - التحقق من ملكية الدور (`state.currentTurn === callerSeat.color`).
  - رفض الحركات المتعارضة عبر `expectedVersion`.
  - منع تنفيذ نفس الحركة مرتين عبر `actionId`.
  - الحفاظ على جميع حقول موقعك الإضافية عبر `previousRaw`.
- **وضع `authorityMode: 'external'`:** إذا كان موقعك ينفّذ الحركات عبر Backend / Cloud Functions، مرّر `externalDispatcher` وسيفوّض الـ Adapter أوامر اللعب إليها دون كتابة مباشرة للحالة من العميل.

---

## 4. مثال الدمج داخل موقعك الخارجي

```ts
import {
  ref,
  get,
  set,
  update,
  onValue,
  runTransaction,
  onDisconnect,
  serverTimestamp,
} from 'firebase/database';
import { createFirebaseRealtimeAdapter } from './src/sync/index.ts';

// db و auth مُهيّآن بالفعل في موقعك الخارجي
export const ludoSync = createFirebaseRealtimeAdapter({
  db,
  auth,
  rtdb: { ref, get, set, update, onValue, runTransaction, onDisconnect, serverTimestamp },
  schema: {
    getRoomPath: (roomId) => `/* مسار الغرفة الفعلي لديك */`,
    getGameStatePath: (roomId) => `/* مسار حالة Ludo الفعلي لديك */`,
    getPlayerConnectedPath: (roomId, uid) => `/* مسار اتصال اللاعب الفعلي لديك */`,
    decodeRoom: (raw, roomId) => { /* حوّل حقول غرفتك إلى SyncRoomSnapshot */ },
    encodeRoom: (nextRoom, prevRaw) => { /* ادمج nextRoom مع prevRaw دون حذف حقولك */ },
    decodeGameState: (raw) => raw,
    encodeGameState: (nextState) => nextState,
  },
  // أو 'external' إذا كانت الكتابة تتم حصرياً عبر Backend/Functions
  authorityMode: 'transaction',
});
```

---

## 5. قائمة التحقق المطلوبة عند الدمج الفعلي

بعد تزويد `schema` بمسارات وحقول الـ Lobby الفعلية في موقعك، اختبر الآتي بين **جهازين/حسابين حقيقيين على الأقل**:

1. دخول لاعبين إلى نفس الغرفة وظهور الأسماء والصور والمقاعد لدى الطرفين فوراً.
2. تبديل `ready` لكل لاعب وبدء المباراة من المضيف فقط.
3. رمي النرد وتحريك الأحجار وظهور التحديث الفوري لدى الطرف الآخر مع تطابق `availableRolls`.
4. إرسال نفس `actionId` مرتين والتأكد من عدم تنفيذ الحركة مرتين، وإرسال `expectedVersion` قديم والتأكد من رفضه.
5. تفعيل `AUTO PLAY` ومزامنته بين اللاعبين واستمراره عبر الأدوار حتى إيقافه يدوياً.
6. فصل اتصال أحد اللاعبين ثم إعادة الاتصال (`reconnectRoom`) والتأكد من استعادة مقعده وحالة المباراة كاملة.
7. إنهاء المباراة والتأكد من مزامنة `GAME_OVER` والفائز وتحديث حالة الغرفة.
