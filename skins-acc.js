'use strict';
// Skin aksesuarları (piksel satırları). Saf veri: Node'da (testler) ve tarayıcıda çalışır.
// Tarayıcıda window.DCSkinAcc olarak açılır; mascots.js bu tabloyu çizim sırasında okur.
//
// Her aksesuar: { knight: {ox, oy, rows}, chicken: {ox, oy, rows}, back?: true }
//  - ox, oy: ankraj noktasına göre kayma. Şövalye için ankraj = KNIGHT_TOP'un sol-üst köşesi
//    (kx, ky); tavuk için ankraj = kafanın sol-üst köşesi (hx, cy).
//  - rows: her satır bir piksel satırı. '.' boş (şeffaf), 'a' 'b' 'c' 'd' skin'in accPal renkleri.
//  - back: true ise aksesuar gövdenin ARKASINDA çizilir (kanat, pelerin).
// Kural: aksesuarlar kafayı/gözü örter ama yüz okunur kalır (gözün olduğu piksel boş bırakılır).
(function (g) {
  'use strict';

  const ACC = {
    crown: {
      knight: { ox: 2, oy: 0, rows: ['a.a.a', 'aaaaa'] },
      chicken: { ox: 0, oy: -2, rows: ['a.a.', 'aaaa'] },
    },
    wizard: {
      knight: { ox: 2, oy: -2, rows: ['..b..', '.aca.', '.aaa.', 'bbbbb'] },
      chicken: { ox: 0, oy: -4, rows: ['.a..', 'aca.', 'aaaa', 'bbbb'] },
    },
    pirate: {
      knight: { ox: 2, oy: 0, rows: ['aaaaaaa', '.aacaa.'] },
      chicken: { ox: -1, oy: -2, rows: ['.aaaa.', 'aacaaa'] },
    },
    cowboy: {
      knight: { ox: 1, oy: -2, rows: ['...aaa...', '...aaa...', 'aaaaaaaaa', '..bbbbb..'] },
      chicken: { ox: -1, oy: -3, rows: ['.aaaa.', 'aaaaaa', '..bb..'] },
    },
    tophat: {
      knight: { ox: 2, oy: -2, rows: ['..aaa..', '..bbb..', '..aaa..', 'aaaaaaa'] },
      chicken: { ox: -1, oy: -4, rows: ['..aa..', '..aa..', '..bb..', 'aaaaaa'] },
    },
    party: {
      knight: { ox: 2, oy: -2, rows: ['..c..', '.aba.', '.aaa.', 'aaaaa'] },
      chicken: { ox: 0, oy: -4, rows: ['.c..', '.a..', 'aba.', 'aaaa'] },
    },
    chef: {
      knight: { ox: 2, oy: -2, rows: ['.ccccc.', 'ccccccc', '.ccccc.', '.bbbbb.'] },
      chicken: { ox: -1, oy: -3, rows: ['.cccc.', 'cccccc', 'bbbbbb'] },
    },
    viking: {
      knight: { ox: 0, oy: -1, rows: ['c.........c', '.c.aaaaa.c.', '..aaaaaaa..'] },
      chicken: { ox: -1, oy: -2, rows: ['c....c', 'cbbbbc'] },
    },
    halo: {
      knight: { ox: 3, oy: -2, rows: ['.ccc.', 'c...c'] },
      chicken: { ox: 0, oy: -3, rows: ['.cc.', 'c..c'] },
    },
    flower: {
      knight: { ox: 7, oy: -1, rows: ['.a.', 'aca', '.a.'] },
      chicken: { ox: 2, oy: -2, rows: ['.a.', 'aca', 'aa.'] },
    },
    headband: {
      knight: { ox: 1, oy: 1, rows: ['.aaaaaaa.', 'a.......a'] },
      chicken: { ox: 0, oy: 1, rows: ['aaaa'] },
    },
    antenna: {
      knight: { ox: 4, oy: -1, rows: ['.c.', '.a.', '.b.'] },
      chicken: { ox: 0, oy: -3, rows: ['.c.', '.a.', '.a.'] },
    },
    bucket: {
      knight: { ox: 1, oy: -1, rows: ['..aaaaa..', '.aaacaaa.', 'bbbbbbbbb'] },
      chicken: { ox: -1, oy: -2, rows: ['.aaaa.', 'bbbbbb'] },
    },
    cone: {
      knight: { ox: 2, oy: -2, rows: ['..a..', '.aca.', '.aaa.', 'bbbbb'] },
      chicken: { ox: 0, oy: -3, rows: ['.a..', 'aca.', 'bbbb'] },
    },
    beanie: {
      knight: { ox: 2, oy: 0, rows: ['...c...', '.aaaaa.', 'bbbbbbb'] },
      chicken: { ox: 0, oy: -3, rows: ['.c..', 'aaaa', 'bbbb'] },
    },
    sombrero: {
      knight: { ox: 0, oy: -1, rows: ['....aaa....', '....bbb....', 'aaaaaaaaaaa'] },
      chicken: { ox: -2, oy: -2, rows: ['..aaaa..', 'aaaaaaaa'] },
    },
    bow: {
      knight: { ox: 7, oy: 0, rows: ['a.a', 'aca', 'a.a'] },
      chicken: { ox: 4, oy: -1, rows: ['a.a', 'aca', 'a.a'] },
    },
    shades: {
      knight: { ox: 2, oy: 4, rows: ['aaa.aaa'] },
      chicken: { ox: 0, oy: 1, rows: ['aaa', 'a.a'] },
    },
    mask: {
      knight: { ox: 2, oy: 4, rows: ['aaa.aaa', '.aaaaa.'] },
      chicken: { ox: 0, oy: 2, rows: ['a.a', 'aaa'] },
    },
    bubble: {
      knight: {
        ox: 0, oy: -1,
        rows: [
          '....aaa....',
          '..a.....a..',
          '.a.......a.',
          'a.........a',
          'a.........a',
          '.a.......a.',
          '..a.....a..',
          '....aaa....',
        ],
      },
      chicken: {
        ox: -2, oy: -2,
        rows: ['..aaaa..', '.a....a.', 'a......a', 'a......a', '.a....a.', '..aaaa..'],
      },
    },
    goggles: {
      knight: { ox: 2, oy: 2, rows: ['ddddddd', 'bbb.bbb'] },
      chicken: { ox: -1, oy: 1, rows: ['bbbbbb', '.b.b.b'] },
    },
    horns: {
      knight: { ox: 0, oy: -1, rows: ['c.........c', '.c.......c.', '..c.....c..'] },
      chicken: { ox: -1, oy: -2, rows: ['c....c', '.c..c.'] },
    },
    santa: {
      knight: { ox: 2, oy: -1, rows: ['.....cc', '..aaaa.', '.bbbbbb'] },
      chicken: { ox: -1, oy: -3, rows: ['....cc', '..aaa.', '.bbbbb'] },
    },
    wings: {
      back: true,
      knight: { ox: 0, oy: 6, rows: ['aa.......aa', 'aaa.....aaa', '.aaa...aaa.'] },
      chicken: {
        ox: -6, oy: 3,
        rows: ['aa......aa....', 'aaa.....aaa...', '.aa.....aa....'],
      },
    },
    scarf: {
      knight: { ox: 1, oy: 6, rows: ['.aaaaaaa.', '........a', '........a'] },
      chicken: { ox: -1, oy: 3, rows: ['aaaaaa', '.....a'] },
    },
    cape: {
      back: true,
      knight: {
        ox: 0, oy: 7,
        rows: ['a.........a', 'a.........a', 'aa.......aa', 'aaa.....aaa'],
      },
      chicken: {
        ox: -6, oy: 3,
        rows: ['aa......aa....', 'aaaa....aaaa..', 'aaaaa...aaaaa.'],
      },
    },
  };

  const IDS = Object.keys(ACC);
  const api = { ACC, IDS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else g.DCSkinAcc = api;
})(typeof window !== 'undefined' ? window : globalThis);
