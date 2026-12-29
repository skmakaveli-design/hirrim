# hirrim

**hirrim**, kendi bilgisayarınızda çalışan ücretsiz bir sohbet uygulamasıdır. Ücretli barındırma, ücretli API veya lisans gerekmez.

Ekranın en üstünde ayrı bir alanda **hirrim** yazar. Onun altında ana başlık **ChaMak** durur. ChaMak’ın altında seçilebilir alt başlık vardır: **Kartal**, **Kürşad Efe**, **Aize**, **Şerife Mina**. Varsayılan alt başlık Kartal’dır. Seçim tarayıcıda, Windows uygulamasında ve Android uygulamasında hatırlanır.

Konum alanı her açılışta sabit olarak **Ankara/Etlik** gösterir. Uygulama cihazın GPS’ini veya gerçek konumunu okumaz.

Bu sürümün adı yalnızca **hirrim**’dir.

## Ne yapar?

- Tek bir sunucu sizin bilgisayarınızda çalışır.
- İki kişi web, Windows EXE veya Android APK ile giriş yapıp anlık mesajlaşır.
- Üçüncü bir hesap kabul edilmez.
- Mesajlar bu bilgisayarda `data/messages.json` dosyasına yazılır; sunucu yeniden açılınca geçmiş durur.
- Arayüz Türkçedir ve koyu temalıdır.
- İstemcilerde sunucu adresi yazılabilir.
- Sesli mesaj kaydedilir, kendi sunucunuza yazılır ve sohbette dinlenir.
- Fotoğraf çekilebilir veya galeriden seçilip gönderilebilir. Fotoğraflar kendi sunucunuzda durur. Bir fotoğraf en fazla **2 MB** olabilir.
- İki kişi görüntülü arama yapabilir. Ücretsiz genel STUN kullanılır: `stun:stun.l.google.com:19302`.
- İş / hatırlatma kaydedilir. Saati gelince uyarı çıkar. İşler kendi sunucunuzda `data/jobs.json` dosyasında durur.

Bu uygulama uzak masaüstü, bilgisayar uzaktan kontrolü, uzaktan komut, VPN, tünel, vekil sunucu veya başka bir bilgisayarın dosyalarına erişim sunmaz.

## Ses ve görüntülü arama

**Ses** düğmesine basın, konuşun, tekrar basınca kayıt karşı tarafa gider. Kayıt `data/voice/` içinde durur. Ücretli konuşma veya medya servisi yoktur.

**Görüntülü ara** iki kişi arasında WebRTC kullanır. Aynı Wi-Fi veya yerel ağda çalışması beklenir. Ücretli TURN sunucusu yoktur. Farklı ağlarda, özellikle sıkı NAT arkasında, doğrudan bağlantı kurulamayabilir. Bu durumda aynı yerel ağı kullanın.

Tarayıcı, Windows ve Android kamera ile mikrofon izni ister.

## İş ve bildirim

Sohbette **İş** düğmesine basın. İş adı, tarih-saat ve kime gideceğini seçin: **Bana**, **Karşı tarafa** veya **İkimize**. E-posta yoktur.

Uygulama açıkken uyarı hemen sohbet ekranında görünür.

Uygulama kapalıyken ücretli bildirim servisi kullanılmaz. Cihazın kendi yerel bildirimi kullanılır.

- **Android APK:** İlk açılışta bildirim izni istenir. İş kaydedildikten sonra uygulama o işi alan telefonda bir kez açık olmalıdır; yerel alarm o zaman kurulur. Uygulama kapalı olsa da alarm saatinde bildirim çıkar. Android tam saatli alarmı kapatmışsa en yakın izin verilen yerel alarm kullanılır; bildirim birkaç dakika gecikebilir. Telefon yeniden açılınca kayıtlı alarmlar yeniden kurulur.
- **Windows EXE:** Windows’un kendi bildirim penceresi kullanılır. Pencere kapatılınca uygulama sistem tepsisinde kalır ve zamanı gelince bildirim gösterir. Tepsideyken saat saniye hassasiyetindedir. Uygulama tamamen kapatılırsa Windows Görev Zamanlayıcı ile yerel bir görev kurulur; bu durumda saat dakika hassasiyetindedir. Tamamen kapalı bir Windows uygulaması, işletim sistemi onu yeniden başlatmadan kendi kendine uyanamaz. Ücretli itme bildirimi yoktur.
- **Tarayıcı:** Uygulama açıkken ekranda uyarı çıkar. Tarayıcı izni varsa sistem bildirimi de gösterilir. Sekme tamamen kapalıysa tarayıcı kendi kendine uyanmaz.

Karşı tarafa iş vermek için iki kişinin de giriş yapmış olması gerekir.

## Fotoğraf

Telefonda **Kamera** ile çekip gönderebilir, **Foto** ile kayıtlı bir resmi seçebilirsiniz. Windows ve web’de **Foto** dosya seçer; tarayıcı veya uygulama izin verirse **Kamera** da çekim yapar. Resimler `data/photos/` klasörüne yazılır. Ücretli depolama yoktur. Sınır: fotoğraf başına 2 MB. JPEG, PNG, GIF ve WEBP kabul edilir.

## Gerekenler

- [Node.js](https://nodejs.org/) 18 veya daha yenisi (ücretsiz)
- İkinci kişi başka cihazdan bağlanacaksa herkes aynı Wi-Fi veya yerel ağda olmalıdır.

```bash
node -v
npm -v
```

## Sunucuyu ücretsiz çalıştırma

```bash
npm install
npm start
```

İlk açılışta sunucu kısa bir **aile kodu** üretir ve `data/ilk-giris.txt` dosyasına yazar. Bu dosya git’e eklenmez. E-posta, telefon veya üyelik kaydı yoktur.

Tarayıcıda açın:

```text
http://127.0.0.1:3000
```

Aile kodunu `data/ilk-giris.txt` içinden okuyun. Her kişi kısa bir görünen ad ve bu kodu yazar. İlk iki ad sohbete alınır; üçüncü ad reddedilir.

Durdurmak için `Ctrl+C`.

## İkinci kişi aynı ağdan nasıl bağlanır?

1. `npm start` çıktısındaki **Ağ adresi** satırına bakın. Örnek: `http://192.168.1.20:3000`
2. İkinci kişi aynı Wi-Fi ağına bağlı olsun.
3. Tarayıcıda, Windows uygulamasında veya Android uygulamasında bu adresi yazsın.
4. Kısa bir görünen ad ve aile koduyla giriş yapsın.

Windows’ta IP için `ipconfig`, macOS veya Linux’ta `ip addr` kullanın. Güvenlik duvarı 3000 portunu engelliyorsa yalnızca yerel ağ için izin verin.

## Windows uygulaması

`hirrim.exe` dosyasını açın.

1. Alt başlığı seçin.
2. Sunucu adresini yazın. Aynı bilgisayardaysa `http://127.0.0.1:3000`
3. **Bağlan**’a basın, sonra giriş yapın.

Sunucu adresini yeniden değiştirmek için `Ctrl+Shift+L`.

Kaynak koddan üretmek için:

```bash
cd desktop
npm install
npm run dist:win
```

Çıktı: `desktop/dist/hirrim.exe`

## Android uygulaması

`hirrim.apk` dosyasını telefona yükleyin.

1. Alt başlığı seçin.
2. Sunucu adresini yazın. Örnek: `http://192.168.1.20:3000`
3. **Bağlan**’a basın, sonra giriş yapın.

Telefon `127.0.0.1` yazarsa kendi kendine bağlanır; sunucunun ağ adresini kullanın.

```bash
cd android
./gradlew assembleRelease
```

## Alt başlık

Giriş ekranındaki **Alt başlık** listesinden Kartal, Kürşad Efe, Aize veya Şerife Mina seçilir. Ana başlık ChaMak, en üstteki ad hirrim olarak kalır.

## Aile kodunu kendiniz belirlemek

```bash
CHAT_FAMILY_CODE=AILE42 npm start
```

Kodu depoya yazmayın. Çocuklardan kişisel bilgi istemeyin.

## Test

```bash
npm test
```
