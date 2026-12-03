# Session wipe

DeepSeek Harness'ta olmayan bir silme işlemi ekler. Kenar çubuğundaki her oturumun
`...` menüsüne **Kalıcı olarak sil…** satırı gelir; seçildiğinde önce Host'a bu
silmenin neye dokunacağını soran, onu gösteren ve ancak sonra onay isteyen bir
pencere açılır.

## Kurulumdan sonra

Eklentiyi etkinleştirdikten sonra Host rotasının yüklenmesi için DSH'yi bir kez
yeniden başlatın. Ek ayar, API anahtarı veya harici araç gerekmez.

## Neyi siler

Seçilen oturum ve onun oluşturduğu alt oturumlar için:

| Veri | Konum |
| --- | --- |
| Konuşma log dizini, her format sürümü | `<kalıcılık kökü>/<proje anahtarı>/<kodlanmış id>/` |
| Projeksiyon önbelleği belgesi ve `.bak.*` kardeşleri | `<DSH_HOME>/storages/session_projcache/sessions/` |
| Çalışma alanı üyeliği, sabitleme, arşiv işareti | kalıcı Workspace kaydı |
| Oturuma bağlı zamanlanmış hatırlatmalar | Schedule kataloğu |
| Oturum kapsamlı taşma dizini (aşırı büyük araç çıktısı) | arka ucun kullanmış olabileceği her taşma kökü |
| Arama dizini satırları | birleşik arama arka ucunda tek bir korpus uzlaştırması |

Alt oturumlar zincirleme silinir. Bir fork **alt oturum değildir** — başlığı kaynak
oturumu gösterir ama bağımsız bir üst düzey oturumdur, bu yüzden korunur.

## Bilerek korudukları

- Oturumun çalışma alanında oluşturduğu dosyalar. Konuşma silmek dosya geri alma
  değildir; bunun için Git kullanın.
- `<DSH_HOME>/attachments` altındaki ekler. İçerik adreslidir ve başka oturumlar
  tarafından referans edilebilir.

## Silme neden güvenli

1. **Kimlik** — oturum id'si herhangi bir yol kurulmadan önce
   `^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$` ile eşleşmeli; her yol parçası JSONL
   kalıcılık arka ucunun kullandığı `encodeSegment` / `projectKey` kurallarıyla
   kodlanır.
2. **Yol çiti** — bir dizin ancak tam olarak `<kök>/<proje>/<kodlanmış id>` ise,
   sembolik bağ veya junction değilse ve `realpath` sonrası gerçek kökün içinde
   kalıyorsa silinebilir.
3. **Yazmadan önce ret** — DSH'nin bellekte tuttuğu oturum, *Önce bellekten serbest
   bırak* işaretlenmedikçe reddedilir; çalışan iş, *Çalışan işini durdur*
   işaretlenmedikçe reddedilir. Bu yanıtlar kesinleşmeden hiçbir şey yazılmaz.
4. **Karantina** — her dizin önce gizli bir kardeş adına taşınır. Bu, oturumu atomik
   olarak görünmez kılar ve herhangi bir üst veri değişmeden önce dosya sisteminin
   yazılabilir olduğunu kanıtlar; başarısız bir taşıma, taşınmış olanı geri alır.
5. **Önce üst veri, sonra temizlik** — kayıtlar, önbellek, hatırlatmalar ve taşma
   dosyaları log hâlâ karantina adıyla kurtarılabilirken temizlenir, ardından
   karantina dizinleri kaldırılır. Başarısız bir temizlik, başarı iddia etmek yerine
   kalan yolu bildirir.

## Taşıma

Tek rota, `POST /api/session-wipe`, Connection servisinin owner-only Fetch
kanalına kayıtlıdır. Normal `/api` taşımasının imzalı tarayıcı çerezini, Host/Origin
çitini ve başlatma belirteci kabulünü devralır; ayrı port, özel başlık veya
kimlik doğrulamasız yol yoktur. İstek gövdesi 64 KiB ile sınırlıdır.

## Ret kodları

Rota `{ ok: false, error: { code, message, details? } }` döndürür. Pencere bilinen
kodları çevirir; diğerleri olduğu gibi gösterilir.

| Kod | Durum | Anlam |
| --- | --- | --- |
| `INVALID_JSON` / `INVALID_REQUEST` / `INVALID_ACTION` | 400 | İstek zarfı bozuk. |
| `INVALID_SESSION_ID` | 400 | id tek bir adreslenebilir yol parçası değil. |
| `CONFIRMATION_REQUIRED` | 400 | `delete` çağrısında `confirm: true` yok. |
| `INVALID_LANGUAGE` | 400 | Dil `auto` / `tr` dışında. |
| `BODY_TOO_LARGE` | 413 | Gövde 64 KiB'ı aşıyor. |
| `SESSION_NOT_FOUND` | 404 | Kayıt, log ve artık muhasebe yok. |
| `SESSION_PENDING` | 409 | Oturumun henüz diske yazılmamış tutamacı var. |
| `SESSION_ACTIVE` | 409 | Çalışan iş var; `stopActivity` ile tekrar deneyin. |
| `SESSION_STILL_ACTIVE` | 409 | İş zamanında durmadı. |
| `SESSION_LOADED` | 409 | DSH oturumu hâlâ tutuyor; `force` ile tekrar deneyin. |
| `SESSION_RELEASE_FAILED` | 409 | Oturum deposu bir bırakma yolu sunmuyor. |
| `DELETE_IN_PROGRESS` | 409 | Aynı id zaten siliniyor. |
| `ARTIFACT_BUSY` | 409 | Dizin karantinaya alınamadı; hiçbir şey değişmedi. |
| `ARTIFACT_SYMLINK` | 409 | Dizin bir bağ; izlemek yerine reddedildi. |
| `ARTIFACT_OUTSIDE_ROOT` / `ARTIFACT_UNSAFE_PATH` | 409 | Çit yolu reddetti. |
| `ARTIFACT_NOT_RESOLVED` | 409 | Kayıt var ama log dizini yok. |
| `SESSION_LIST_FAILED` / `SESSION_ROOT_UNREADABLE` | 500 | Depo okunamadı; hiçbir şey değişmedi. |

## Sınırlar

- **Geri alınamaz.** Pencere bunu söyler ve onay kutusu işaretlenene kadar silme
  düğmesi devre dışı kalır.
- **Gizlilik silgisi değildir.** Daha önce dışa aktarılmış, bir model sağlayıcısına
  yüklenmiş, üçüncü taraf senkronizasyonla yansıtılmış veya telemetriyle yakalanmış
  kopyalar Host'un yerel deposunun dışındadır.
- **Üçüncü taraf defterleri dokunulmaz.** Başka bir eklentinin bu oturum için tuttuğu
  kayıt temizlenmez.
- **Yüklü bir oturumu serbest bırakmak, Agent nesnesini süreçte bırakır** — sonraki
  DSH yeniden başlatmasına kadar. Turn'ü iptal edilir ve oturum deposu girdisi
  düşürülür, bu yüzden sessiz kalır; bu, sürecin hâlâ tuttuğu bir oturumu silmenin
  bedelidir. Serbest bırakma, Session deposunun kendi girdi ayırma yeteneğine
  yaslanır; bu belgelenmiş bir genel API değildir — gelecekteki bir DSH sürümü bunu
  yeniden adlandırırsa silme `SESSION_RELEASE_FAILED` ile reddeder ve yeniden
  başlatma yolu hâlâ çalışır.
- **Zincirleme derinliği 8 seviyeyle sınırlıdır.**
