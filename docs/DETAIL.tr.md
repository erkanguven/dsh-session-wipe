# Oturum Silme / Session Wipe (v2.0.0 — DSH 0.4+)

DeepSeek Harness oturumlarını DSH 0.4'ün yerleşik `ctx.workspaceRegistry.deleteSession()`
API'si üzerinden önizleme ve açık onay eşliğinde kalıcı olarak siler; ayrıca
Günlük oturum yönetimi (tarih gruplama, sabitleme, etiketler, notlar, yerel tam
metin arama, toplu silme ve Markdown indirme) sunar.

## Silinenler

- Oturumun konuşma logu ve bağlı tüm `subagent` ile `side` (yan sohbet) alt
  oturumları (DSH 0.4 yerel silme ve süreçler arası yazma kilidi ile).
- Çalışma alanı üyeliği, sabitleme ve arşiv kayıtları.
- Projeksiyon önbelleği (`<DSH_HOME>/storages/session_projcache/sessions/<id>.json*`).
- Silinen oturumlara bağlı zamanlanmış hatırlatmalar.
- Oturuma ait taşma (`<tmpdir>/dsh-spill-*/`) dizinleri.
- Eklenti metadata kayıtları (`.dsh-session-meta.json` etiket ve notları).

## Korunanlar

- Çalışma alanında oluşturulan proje dosyaları (geri almak için Git kullanın).
- Diğer oturumlarla paylaşılan ek dosyalar.
- Bağımsız `fork` ve `rewind` oturumları.

## Güvenlik akışı

1. **Doğrulama**: Yalnızca kimlik doğrulamalı `POST /api/session-wipe` kanalı
   üzerinden istek ve oturum kimliği kontrolü.
2. **Önizleme**: `subagent` + `side` alt oturumları, disk boyutu, bellek durumu
   ve çalışan işler önceden hesaplanır. Toplu silmede `preview-batch` ile bağlı
   alt oturum sayısı ve çalışan işler onay penceresinde gösterilir.
3. **Mutasyon öncesi fail-closed ret kontrolleri**:
   - `ACTIVITY_CHECK_FAILED` — çalışan iş sorgusu hata verirse silme durdurulur.
   - `SUBAGENT_DELETE_FORBIDDEN` — üst oturumu dururken alt oturum tek başına silinemez.
   - `SESSION_PENDING` — henüz diske yazılmamış oturum.
   - `SESSION_ACTIVE` — çalışan iş varsa açık kullanıcı onayı olmadan silinmez.
   - `SESSION_LOADED` — bellekte yüklü oturum için serbest bırakma onayı gerekir.
4. **Durdurma ve serbest bırakma**: Onaylandığında DSH 0.4 `workspace/session-stop`
   (`{ sessionIds }`) çağrılır ve bellekteki oturum serbest bırakılır.
5. **Yerel silme ve silme sonrası temizlik**: `workspaceRegistry.deleteSession()`
   çağrılır (hata durumunda asla manuel `rm`'ye düşülmez); ardından onaylanan
   silinmiş kimlikler için projeksiyon önbelleği, hatırlatmalar, taşma dosyaları,
   eklenti metadatası temizlenir ve `api-session/removed` olayı yayınlanır
   (DSH `0.4.0-rc.1` `#16727` boşlukları için).

## Yerel DSH 0.4 entegrasyonları

- **Arama**: Mesaj içi arama doğrudan `ctx.sessionSearch` servisini kullanır
  (`Yalnızca mesajlar` → `['prompt', 'response']`; `Başlık, etiket ve not`
  yerel olarak her zaman çalışır).
- **Markdown indirme**: DSH'nin `GET /api/session.markdown?sessionId=...`
  endpoint'ini kullanır; iPhone PWA'da yerel paylaşım panelini (Web Share) açar.
- **Oturum durumu**: DSH 0.4 `uiSession:sessionStatus` servisine bağlanır.
