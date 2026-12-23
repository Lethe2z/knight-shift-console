'use strict';
// Şövalye skin verisi (30 kayıt). Saf veri: her kayıt bir seviye kilidi taşır (level = indeks + 1).
// pal: mascots.js'teki KNIGHT sprite anahtarlarının renk geçersiz kılmaları
//   H miğfer, h miğfer gölgesi, V siper (koyu kalmalı), P tüy, p tüy gölgesi, T tabard (gövde),
//   G altın detay, L bacak, l bacak gölgesi, F bot.
//   Yalnız farklı olan renkler yazılır; boş pal = varsayılan görünüm.
// acc: skins-acc.js'teki aksesuar kimliği ya da null. accPal: aksesuar harfleri a,b,c,d -> renk.
// Tek cümlelik Türkçe açıklama (desc) skin ekranında gösterilir.
// Hem Node (module.exports) hem tarayıcı (window.DCSkins) altında çalışır.
(function (g) {
  const knight = [
    {
      id: 'klasik', name: tr('Klasik Şövalye'), level: 1,
      desc: tr('Her zaman yakışır, hiç çıkmaz moda.'),
      pal: {}, acc: null, accPal: {},
    },
    {
      id: 'gumus-ay', name: tr('Gümüş Ay Şövalyesi'), level: 2,
      desc: tr('Ay ışığında parlar, gece yürüyüşlerinde kimse onu görmez ama o herkesi görür.'),
      pal: { H: '#e4e9f2', h: '#a9b3c4', V: '#0f1422', P: '#9fb4e0', p: '#6f83b8', T: '#3c4a6b', G: '#c8d3e8', L: '#c9d2e0', l: '#8e99ab', F: '#2b3142' },
      acc: null, accPal: {},
    },
    {
      id: 'pijama', name: tr('Pijama Şövalye'), level: 3,
      desc: tr('Savaşa pijamayla çıkmak yasak değil, sadece biraz gülünç.'),
      pal: { H: '#e8ecf6', h: '#b7c0d6', V: '#1a2238', P: '#ffffff', p: '#c5cfe6', T: '#4b6fd1', G: '#ffd166', L: '#5b7bd6', l: '#3f5fb0', F: '#2a3a6a' },
      acc: 'beanie', accPal: { a: '#3b5fbf', b: '#ffffff', c: '#a7c0ff', d: '#ffd166' },
    },
    {
      id: 'sakura-samuray', name: tr('Sakura Samuray'), level: 4,
      desc: tr('Kılıcı değil, çiçek yapraklarını keser; düşmanı kendi kendine güldürür.'),
      pal: { H: '#e9e4ee', h: '#a79fb4', V: '#1c0f1a', P: '#ff8fb8', p: '#d9608f', T: '#7a2d4f', G: '#ffb3cf', L: '#d8cde0', l: '#8e8198', F: '#3a2233' },
      acc: 'headband', accPal: { a: '#ff8fb8', b: '#ffffff', c: '#c2185b', d: '#2b1420' },
    },
    {
      id: 'kova-kafa', name: tr('Kova Kafa'), level: 5,
      desc: tr('Kafasına kova geçirdi, zırhı bile sesinden tanınır.'),
      pal: { H: '#c9ced8', h: '#8f96a4', V: '#14161a', P: '#c0392b', p: '#7a2418', T: '#6b4f2a', G: '#d9a441', L: '#8a8f98', l: '#5c616a', F: '#3a2a1a' },
      acc: 'bucket', accPal: { a: '#9aa3b0', b: '#6b7383', c: '#d9dee7', d: '#c0392b' },
    },
    {
      id: 'mercan-dalgic', name: tr('Mercan Dalgıç'), level: 6,
      desc: tr('Resifin dibinden çıktı, gözlüğü hâlâ suyla dolu, ama yine de yolunu bulur.'),
      pal: { H: '#3cc8c0', h: '#1f8f8a', V: '#0a2a33', P: '#ff7a6b', p: '#d4563f', T: '#1d6f86', G: '#ffd38a', L: '#2fa3b8', l: '#1a6f80', F: '#133b46' },
      acc: 'goggles', accPal: { a: '#ffd38a', b: '#7fe7ff', c: '#ff7a6b', d: '#133b46' },
    },
    {
      id: 'sef', name: tr('Şef Şövalye'), level: 7,
      desc: tr('Düşmanı tavuk gibi çevirir, sosu ise kılıcından bile keskindir.'),
      pal: { H: '#d9d4c7', h: '#a59f92', V: '#2a2420', P: '#f5f2ea', p: '#d8d2c4', T: '#3a3f4b', G: '#e8e3d6', L: '#bfb8a8', l: '#8f887a', F: '#3b2f28' },
      acc: 'chef', accPal: { a: '#ffffff', b: '#d8d2c4', c: '#c0392b', d: '#3a3f4b' },
    },
    {
      id: 'vaha-bedevi', name: tr('Vaha Bedevisi'), level: 8,
      desc: tr('Kumu zırhına, eşarbı yüzüne sardı; sıcağa karşı tek şikâyeti serinliktir.'),
      pal: { H: '#e8c98f', h: '#b8925a', V: '#1f1408', P: '#27c4b0', p: '#1a9e90', T: '#8a5a1c', G: '#f0a63a', L: '#d9b178', l: '#a37d4a', F: '#4a3218' },
      acc: 'headband', accPal: { a: '#f0a63a', b: '#c98a2c', c: '#fff3dc', d: '#27c4b0' },
    },
    {
      id: 'kovboy', name: tr('Kovboy Şövalye'), level: 9,
      desc: tr('Atına binmeden önce sahiden kovboy olduğunu kanıtlamak için şapkasını düzeltir.'),
      pal: { H: '#d8b48a', h: '#a8825a', V: '#1a0f08', P: '#a8562d', p: '#7d3b1e', T: '#6b3e1f', G: '#e0b04a', L: '#7a4a24', l: '#5a3418', F: '#2a1a10' },
      acc: 'cowboy', accPal: { a: '#6b3e1f', b: '#4a2812', c: '#e0b04a', d: '#f5e6c8' },
    },
    {
      id: 'hacker', name: tr('Hacker Şövalye'), level: 10,
      desc: tr('Düşmanın şifresini kırdı, ama önce gözlüğünü sayıyor, çünkü şık olmak zorunda.'),
      pal: { H: '#3a4a3a', h: '#1f2e1f', V: '#052010', P: '#39ff7a', p: '#1fbf55', T: '#0c2a18', G: '#39ff7a', L: '#174a2c', l: '#0c2e1b', F: '#0a1a10' },
      acc: 'shades', accPal: { a: '#101410', b: '#2b2b2b', c: '#39ff7a', d: '#0a0f0a' },
    },
    {
      id: 'korsan', name: tr('Korsan Şövalye'), level: 11,
      desc: tr('Hazine haritası yerine ekmek kırıntısı bulmuş, yine de yelkenleri açık.'),
      pal: { H: '#9aa0a6', h: '#6a7075', V: '#15110d', P: '#c0392b', p: '#8e2a1f', T: '#22345c', G: '#f2c14e', L: '#5b4636', l: '#3e2f24', F: '#1c140e' },
      acc: 'pirate', accPal: { a: '#1b1b1b', b: '#f2c14e', c: '#ffffff', d: '#c0392b' },
    },
    {
      id: 'wukong', name: tr('Wukong Maymun Kral'), level: 12,
      desc: tr('Bulutu kıvırıyor, göğü sarsıyor, sadece bir kuyruk tutturmak istiyor.'),
      pal: { H: '#e6b83c', h: '#b8862a', V: '#2a0a04', P: '#e8402b', p: '#9a2412', T: '#a8291a', G: '#ffe08a', L: '#d9a52e', l: '#9c6e1a', F: '#5a1a0c' },
      acc: 'crown', accPal: { a: '#ffc53d', b: '#e8402b', c: '#fff0d2', d: '#8a2d18' },
    },
    {
      id: 'viking', name: tr('Viking Şövalye'), level: 13,
      desc: tr('Boynuzlu kaskı var ama fazla gürültü yapınca komşuları ilk onu şikâyet eder.'),
      pal: { H: '#8a8f98', h: '#5c616a', V: '#14161a', P: '#c0392b', p: '#7a2418', T: '#7a4a2a', G: '#d6a046', L: '#8a8f98', l: '#5c616a', F: '#3a2a1a' },
      acc: 'viking', accPal: { a: '#e9e1cc', b: '#b79a6a', c: '#8a8f98', d: '#7a2418' },
    },
    {
      id: 'ninja', name: tr('Ninja Şövalye'), level: 14,
      desc: tr('Kimse onu görmez; ta ki karnı guruldayana kadar.'),
      pal: { H: '#3a3e4c', h: '#22252f', V: '#05050a', P: '#8e1b1b', p: '#5a0f0f', T: '#15161c', G: '#5a5f70', L: '#2a2c36', l: '#15161c', F: '#0c0c10' },
      acc: 'mask', accPal: { a: '#1a1a22', b: '#5a5f70', c: '#c0392b', d: '#0c0c10' },
    },
    {
      id: 'kutup-kasifi', name: tr('Kutup Kaşifi'), level: 15,
      desc: tr('Buz gibi bir sabahta bere takıp keşfe çıkar, ama eldivenlerini unutur.'),
      pal: { H: '#dff4ff', h: '#a9c9d6', V: '#0b2233', P: '#40c8e0', p: '#1f8fa6', T: '#1f7a8c', G: '#9de4f2', L: '#b8d9e6', l: '#7fa9bd', F: '#2b4a5c' },
      acc: 'beanie', accPal: { a: '#3ad0d8', b: '#ffffff', c: '#1f8fa6', d: '#0b2233' },
    },
    {
      id: 'buyucu', name: tr('Büyücü Şövalye'), level: 16,
      desc: tr('Kılıcını sihirle değiştirdi, ama büyüsü hep bir yumurta gibi kırılıyor.'),
      pal: { H: '#7b5ea7', h: '#4f3b7a', V: '#0f0a1e', P: '#c084fc', p: '#8b4fd1', T: '#2c1f5a', G: '#ffd166', L: '#5a3f8f', l: '#3a2a66', F: '#1a1230' },
      acc: 'wizard', accPal: { a: '#2c1f5a', b: '#ffd166', c: '#c084fc', d: '#1a1230' },
    },
    {
      id: 'robot', name: tr('Robot Şövalye'), level: 17,
      desc: tr('Bip bip diye dövüşür, savaş bitince kendini şarj etmeyi unutmamak için not alır.'),
      pal: { H: '#9aa6b5', h: '#6b7685', V: '#0c1822', P: '#ff4d4d', p: '#b32d2d', T: '#4a5a6e', G: '#ffcf40', L: '#7d8a9c', l: '#55606f', F: '#2b323d' },
      acc: 'antenna', accPal: { a: '#c9d3df', b: '#ff4d4d', c: '#6b7685', d: '#55606f' },
    },
    {
      id: 'murekkep-usta', name: tr('Mürekkep Usta'), level: 18,
      desc: tr('Her darbesi bir hat; hat bozulursa savaş da bozulur, o yüzden tek vuruşta biter.'),
      pal: { H: '#e9e4d6', h: '#b5ae9b', V: '#080706', P: '#d9382c', p: '#8c1f17', T: '#111010', G: '#d9382c', L: '#e9e4d6', l: '#b5ae9b', F: '#0a0908' },
      acc: 'headband', accPal: { a: '#d9382c', b: '#111010', c: '#f4ecdc', d: '#8c1f17' },
    },
    {
      id: 'astronot', name: tr('Astronot Şövalye'), level: 19,
      desc: tr('Kalkanını dünyadan uzakta bıraktı, ama kalbi hâlâ yıldızlarda.'),
      pal: { H: '#f2f4f7', h: '#c7ccd6', V: '#0d1d33', P: '#ff6b35', p: '#c24d20', T: '#2f6fd1', G: '#ffb020', L: '#d9dee8', l: '#aab2c0', F: '#3a4250' },
      acc: 'bubble', accPal: { a: '#bfe6ff', b: '#ffffff', c: '#7fd3ff', d: '#2f6fd1' },
    },
    {
      id: 'noel-baba', name: tr('Noel Baba Şövalye'), level: 20,
      desc: tr('Hediye dağıtmak için kılıcını bıraktı, ama yine de düşmana paket sarıyor.'),
      pal: { H: '#c8433b', h: '#8f2c27', V: '#1a0b0b', P: '#ffffff', p: '#cfd6e0', T: '#f2eee4', G: '#ffd166', L: '#2f6b3f', l: '#1f4a2b', F: '#2a1a14' },
      acc: 'santa', accPal: { a: '#c8433b', b: '#f2eee4', c: '#ffffff', d: '#2f6b3f' },
    },
    {
      id: 'buhar-muhendisi', name: tr('Buhar Mühendisi'), level: 21,
      desc: tr('Kılıcı bile dişlilerle çalışıyor; düşmanı önce buharla boğar, sonra özür diler.'),
      pal: { H: '#8a7a64', h: '#5a4d3d', V: '#120d08', P: '#c77a3a', p: '#8a4f22', T: '#4a3424', G: '#d8a04a', L: '#6b5840', l: '#463828', F: '#2a1d12' },
      acc: 'tophat', accPal: { a: '#2a211a', b: '#d8a04a', c: '#6b5840', d: '#3a2d20' },
    },
    {
      id: 'siber-ronin', name: tr('Siber Ronin'), level: 22,
      desc: tr('Neon ışıkta kılıç sallar; gölgesi bile kendi ışığına fazla parlak gelir.'),
      pal: { H: '#5b4f9a', h: '#3a3170', V: '#050410', P: '#27f5ff', p: '#00b8c4', T: '#1a1530', G: '#ff4fd8', L: '#221c3a', l: '#15122a', F: '#0b0a18' },
      acc: 'shades', accPal: { a: '#0b0a18', b: '#ff4fd8', c: '#27f5ff', d: '#5b4f9a' },
    },
    {
      id: 'cehennem-katili', name: tr('Cehennem Katili'), level: 23,
      desc: tr('Boynuzları gerçek, ama kimseye zarar vermez; sadece kendi kahvesini ısıtır.'),
      pal: { H: '#4a7a3a', h: '#2e5224', V: '#0a0f08', P: '#ff5a1a', p: '#b33a0e', T: '#5a1a10', G: '#ff7a1a', L: '#2d4a2a', l: '#1a2e18', F: '#1a0d08' },
      acc: 'horns', accPal: { a: '#e8dcc0', b: '#c9b48a', c: '#ff7a1a', d: '#3a1a10' },
    },
    {
      id: 'semavi-sovalye', name: tr('Semavi Şövalye'), level: 24,
      desc: tr('Zırhı altın, kalbi yumuşak; düşmanı bile kutsamayı ihmal etmez.'),
      pal: { H: '#f4c95d', h: '#c9962e', V: '#2a1f08', P: '#ffffff', p: '#cfd6e0', T: '#3a4c9a', G: '#fff1b8', L: '#e6b84a', l: '#b58a2a', F: '#4a3510' },
      acc: 'halo', accPal: { a: '#fff6c4', b: '#ffe27a', c: '#ffffff', d: '#f4c95d' },
    },
    {
      id: 'cthulhu-rahibi', name: tr('Cthulhu Rahibi'), level: 25,
      desc: tr('Dualarını fısıldar, deniz canavarlarını davet eder; yine de ev ödevini bitirir.'),
      pal: { H: '#4b8f8a', h: '#2e5f5b', V: '#0a1414', P: '#9d6bff', p: '#6a3fd1', T: '#4a2a6b', G: '#7fe7d0', L: '#3d6e6a', l: '#274d4a', F: '#1a1030' },
      acc: 'wizard', accPal: { a: '#3a2466', b: '#7fe7d0', c: '#9d6bff', d: '#1a1030' },
    },
    {
      id: 'kozmik-gezgin', name: tr('Kozmik Gezgin'), level: 26,
      desc: tr('Galaksiyi bir partiye çevirdi; konuklar yıldızlardan geldi, pastayı da yıldızlar yedi.'),
      pal: { H: '#5b3fa8', h: '#3a2776', V: '#0b0820', P: '#ff7ad9', p: '#c040a0', T: '#2a1d5e', G: '#c77dff', L: '#4a2f8a', l: '#2e1d60', F: '#14102e' },
      acc: 'party', accPal: { a: '#ff7ad9', b: '#7aa2ff', c: '#ffd36e', d: '#c77dff' },
    },
    {
      id: 'peynir-sovalye', name: tr('Peynir Şövalye'), level: 27,
      desc: tr('Delikleri zırhın havalandırması; düşman kokusundan kaçmak zorunda kalır.'),
      pal: { H: '#ffd84a', h: '#e0a92a', V: '#3a2a08', P: '#fff6c4', p: '#ffd84a', T: '#b57a0a', G: '#fff0a0', L: '#ffe066', l: '#d9a92a', F: '#7a4a10' },
      acc: 'cone', accPal: { a: '#ffd84a', b: '#f2b705', c: '#fff0a0', d: '#b57a0a' },
    },
    {
      id: 'lastik-ordek', name: tr('Lastik Ördek Kostümü'), level: 28,
      desc: tr('Vızıldayan ördek kostümüyle savaşır; düşman hep gülerek kalkanı bırakır.'),
      pal: { H: '#ffd23a', h: '#e0a500', V: '#2a1c00', P: '#ff6b1a', p: '#c04a00', T: '#ff8c1a', G: '#ffe98a', L: '#ffb347', l: '#e08a1a', F: '#7a4a00' },
      acc: 'headband', accPal: { a: '#ff8c1a', b: '#ffe98a', c: '#ffffff', d: '#b8610a' },
    },
    {
      id: 'kral', name: tr('Kral Şövalye'), level: 29,
      desc: tr('Mor pelerini hiç çıkarmaz; tahta oturmadan önce kılıcını bir kez daha ayarlar.'),
      pal: { H: '#8e5cd6', h: '#5a3599', V: '#0e0716', P: '#ffd700', p: '#c9a000', T: '#2b1450', G: '#ffd700', L: '#6e3fb0', l: '#4a2680', F: '#1a0c2e' },
      acc: 'cape', accPal: { a: '#5a2a9a', b: '#ffd700', c: '#c9a0ff', d: '#2b1450' },
    },
    {
      id: 'efsane-altin', name: tr('Efsane Altın'), level: 30,
      desc: tr('Her şeyi altın yaptı: zırh, kalkan, hatta kendi gülüşü; tek sorun sıcaklığı.'),
      pal: { H: '#ffd700', h: '#b8860b', V: '#2a1d00', P: '#fff8c4', p: '#e0b030', T: '#8a6a1a', G: '#fff2a8', L: '#f0c040', l: '#b8860b', F: '#5a4010' },
      acc: 'crown', accPal: { a: '#fff2a8', b: '#ffd700', c: '#e8402b', d: '#b8860b' },
    },
  ];

  const DCSkins = g.DCSkins || {};
  DCSkins.knight = knight;
  g.DCSkins = DCSkins;
  if (typeof module !== 'undefined' && module.exports) module.exports = DCSkins;
})(typeof window !== 'undefined' ? window : globalThis);
