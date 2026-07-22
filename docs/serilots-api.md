# Seri/Lot API — Frontend Entegrasyon Belgesi

Bu belge, kantar uygulamasında malzeme bazlı **kullanılabilir seri/lot listesini** getiren arka uç endpoint'ini tanımlar.

---

## Genel Bakış

| Özellik | Değer |
|---------|-------|
| Endpoint | `GET /serilots` |
| Kaynak | Logo ERP (`SERILOTN`, `SLTRANS`) |
| Amaç | Seçilen malzeme için stokta kalan, tüketilebilir seri/lot hareketlerini listelemek |
| Varsayılan sıralama | `slCode` artan |
| Varsayılan sayfa boyutu | 50 |

### Ne zaman çağrılmalı?

- Sipariş satırındaki malzeme **seri/lot takipli** ise (`item.tracked === true`, Logo `TRACKTYPE !== 0`).
- Kullanıcı tartım veya sevkiyat sırasında hangi seri/lottan ne kadar kullanılacağını seçecekse.

`itemRef` değeri, sipariş listesinden gelen `item.id` alanıdır (`LG_ITEMS.LOGICALREF`).

---

## Kimlik Doğrulama ve Zorunlu Header'lar

Tüm isteklerde diğer kantar API endpoint'leriyle aynı header'lar kullanılır:

| Header | Zorunlu | Açıklama |
|--------|---------|----------|
| `Authorization` | Evet | JWT token (`Bearer <token>`) |
| `Firm` | Evet | Firma numarası (ör. `1`, `2`) |
| `Period` | Evet | Dönem numarası (ör. `1`, `12`) |

### Yetkili roller

- `admin` (tüm kaynaklar)
- `planner`
- `weigher`

---

## İstek

```
GET /serilots?itemRef={itemId}&q={arama}&p={sayfa}&pageSize={boyut}&sort={alan}&order={asc|desc}
```

### Query parametreleri

| Parametre | Tip | Zorunlu | Varsayılan | Açıklama |
|-----------|-----|---------|------------|----------|
| `itemRef` | number | **Pratikte evet** | — | Malzeme referansı (`item.id`). Verilmezse tüm malzemelerin seri/lotları döner; UI'da her zaman malzeme seçildikten sonra gönderilmeli. |
| `q` | string | Hayır | — | Seri/lot kodu veya adında arama (`LIKE`) |
| `p` | number | Hayır | `0` | Sayfa indeksi (0 tabanlı) |
| `pageSize` | number | Hayır | `50` | Sayfa başına kayıt |
| `sort` | string | Hayır | `slCode` | Sıralama alanı (response alan adı) |
| `order` | string | Hayır | `asc` | `asc` veya `desc` |

### Örnek istekler

```http
GET /serilots?itemRef=15234 HTTP/1.1
Authorization: Bearer eyJhbGciOiJIUzI1NiIs...
Firm: 1
Period: 1
```

```http
GET /serilots?itemRef=15234&q=LOT-2024&p=0&pageSize=20&sort=remAmount&order=desc HTTP/1.1
Authorization: Bearer eyJhbGciOiJIUzI1NiIs...
Firm: 1
Period: 1
```

---

## Yanıt

### Başarılı yanıt — `200 OK`

Body: **JSON dizisi** (`ISerilot[]`)

Response header:

| Header | Açıklama |
|--------|----------|
| `X-Total-Count` | Filtreye uyan toplam kayıt sayısı (sayfalama için) |

### Örnek yanıt

```json
[
  {
    "slRef": 1001,
    "slCode": "LOT-2024-001",
    "slName": "Parti 001",
    "sltRef": 5001,
    "stFicheRef": 200,
    "stTransRef": 300,
    "remUnitAmount": 1000,
    "lineUnit": 23,
    "lineUnitCode": "KG",
    "remAmount": 1000,
    "mainUnit": 23,
    "mainUnitCode": "KG",
    "uInfo1": 1,
    "uInfo2": 1
  },
  {
    "slRef": 1002,
    "slCode": "LOT-2024-002",
    "slName": "Parti 002",
    "sltRef": 5002,
    "stFicheRef": 201,
    "stTransRef": 301,
    "remUnitAmount": 500,
    "lineUnit": 23,
    "lineUnitCode": "KG",
    "remAmount": 500,
    "mainUnit": 23,
    "mainUnitCode": "KG",
    "uInfo1": 1,
    "uInfo2": 1
  }
]
```

Boş liste geçerli bir yanıttır (`[]`, `X-Total-Count: 0`).

---

## TypeScript Arayüzü

```typescript
interface ISerilot {
  slRef: number;           // Seri/lot kartı referansı (SERILOTN.LOGICALREF)
  slCode: string;          // Seri/lot kodu
  slName: string;          // Seri/lot adı
  sltRef: number;          // Seri/lot hareket satırı referansı (SLTRANS.LOGICALREF)
  stFicheRef: number;      // Stok fişi referansı
  stTransRef: number;      // Stok hareket satırı referansı
  remUnitAmount: number;   // Satır biriminde kalan miktar
  lineUnit: number;        // Satır birimi referansı (UNITSETL.LOGICALREF)
  lineUnitCode: string;      // Satır birimi kodu (ör. KG, ADET)
  remAmount: number;       // Ana birimde kalan miktar
  mainUnit: number;        // Ana birim referansı
  mainUnitCode: string;    // Ana birim kodu
  uInfo1: number;          // Birim dönüşüm katsayısı 1 (Logo)
  uInfo2: number;          // Birim dönüşüm katsayısı 2 (Logo)
}
```

---

## Alan Açıklamaları

### Seri/lot kimliği

| Alan | Kullanım |
|------|----------|
| `slRef` | Seri/lot kartının benzersiz ID'si; seçimde birincil anahtar olarak kullanılabilir |
| `slCode` | Kullanıcıya gösterilecek kod |
| `slName` | Kullanıcıya gösterilecek açıklama/ad |

### Hareket referansları

| Alan | Kullanım |
|------|----------|
| `sltRef` | Bu stok hareketine ait seri/lot satırı; Logo'ya kayıt gönderirken gerekebilir |
| `stFicheRef` | İlgili stok fişi |
| `stTransRef` | İlgili stok hareket satırı |

### Miktar ve birim

| Alan | Kullanım |
|------|----------|
| `remAmount` | Ana birimde kullanılabilir miktar — **maksimum seçilebilir miktar** için temel alan |
| `remUnitAmount` | Satır biriminde kalan miktar |
| `mainUnitCode` / `lineUnitCode` | UI'da birim etiketi olarak göster |
| `uInfo1`, `uInfo2` | Birim çevrimi: `anaMiktar = (satırMiktar * uInfo2) / uInfo1` |

---

## Arka Uç Filtre Mantığı

Endpoint yalnızca **kullanılabilir giriş hareketlerini** döndürür:

- `IOCODE = 1` → Giriş hareketi (stokta mevcut)
- `INTRANSREF = 0` → Başka bir harekete bağlı olmayan serbest kayıt
- `REMAMOUNT > 0` → Kalan miktarı sıfırdan büyük

Yani listedeki her kayıt, seçilen malzeme için **henüz tüketilmemiş** bir seri/lot stoğunu temsil eder.

---

## Frontend Entegrasyon Akışı

```
1. Kullanıcı sipariş satırı seçer
        ↓
2. item.tracked === true mi?
   ├─ Hayır → Seri/lot seçimi gösterme
   └─ Evet  → GET /serilots?itemRef={item.id}
        ↓
3. Liste boş mu?
   ├─ Evet → "Kullanılabilir seri/lot yok" uyarısı
   └─ Hayır → Dropdown / tablo ile seçim
        ↓
4. Kullanıcı seri/lot ve miktar seçer
   Miktar ≤ remAmount (veya birim çevrimiyle remUnitAmount)
```

### Önerilen UI alanları

| Gösterim | Kaynak alan |
|----------|-------------|
| Kod | `slCode` |
| Ad | `slName` |
| Kalan miktar | `remAmount` + `mainUnitCode` |
| Alternatif birim miktarı | `remUnitAmount` + `lineUnitCode` (farklı birimdeyse) |

### Sipariş API'si ile ilişki

Sipariş satırından gelen alanlar:

```typescript
// GET /orders yanıtından
order.item.id       → serilots?itemRef değeri
order.item.tracked  → true ise seri/lot endpoint'i çağır
order.item.code     → UI etiketi
order.item.name     → UI etiketi
```

---

## Sayfalama

Diğer liste endpoint'leriyle aynı pattern:

```typescript
const page = 0;
const pageSize = 50;

const response = await fetch(
  `/serilots?itemRef=${itemId}&p=${page}&pageSize=${pageSize}`,
  { headers: { Authorization, Firm, Period } }
);

const totalCount = Number(response.headers.get('X-Total-Count'));
const serilots: ISerilot[] = await response.json();
```

---

## Hata Durumları

| HTTP | Olası neden |
|------|-------------|
| `401` | Token geçersiz veya eksik |
| `403` | Rol yetkisi yok |
| `400` | Geçersiz `Firm` header'ı (kullanıcının erişimi olmayan firma) |
| `500` | Veritabanı / ERP bağlantı hatası |

---

## Notlar

- Response **tek nesne değil**, doğrudan **dizi** döner (`clients`, `orders` ile aynı).
- Nested alan yok; tüm property'ler düz (flat) yapıdadır.
- `sort` parametresinde response alan adları kullanılır (`slCode`, `remAmount`, `slName` vb.).
- Arama (`q`) yalnızca `slCode` ve `slName` üzerinde çalışır.
