// Catalogue des PC prêtables : source unique, servie au frontend par GET /api/pcs.
// Pour ajouter un appareil, il suffit de l'ajouter ici (et son image dans public/assets/images).
const PCS = [
  {
    id: 'EL-1042',
    name: 'Dell Latitude 5440',
    image: 'assets/images/Dell_Latitude_5440.png',
    specs: ['16 Go RAM', '512 Go SSD', 'Windows 11'],
    accessories: 'Chargeur + Housse',
    tone: 'default'
  },
  {
    id: 'EL-1215',
    name: 'Lenovo ThinkPad E14',
    image: 'assets/images/Lenovo_ThinkPad_E14.png',
    specs: ['16 Go RAM', '512 Go SSD', 'Ubuntu 24.04'],
    accessories: 'Chargeur + Souris',
    tone: 'mint'
  },
  {
    id: 'EL-1108',
    name: 'HP EliteBook 840',
    image: 'assets/images/HP_EliteBook_840.png',
    specs: ['8 Go RAM', '256 Go SSD', 'Windows 11'],
    accessories: 'Chargeur + Housse',
    tone: 'pink'
  },
  {
    id: 'EL-1302',
    name: 'Acer Aspire 5',
    image: 'assets/images/Acer_Aspire_5.png',
    specs: ['8 Go RAM', '256 Go SSD', 'Windows 11'],
    accessories: 'Chargeur inclus',
    tone: 'peach'
  },
  {
    id: 'EL-1411',
    name: 'Asus VivoBook 15',
    image: 'assets/images/Asus_VivoBook_15.png',
    specs: ['16 Go RAM', '512 Go SSD', 'Windows 11'],
    accessories: 'Chargeur + Housse',
    tone: 'default'
  },
  {
    id: 'EL-1504',
    name: 'HP ProBook 450',
    image: 'assets/images/HP_ProBook_450.png',
    specs: ['16 Go RAM', '1 To SSD', 'Windows 11'],
    accessories: 'Chargeur + Sacoche',
    tone: 'mint'
  }
];

const PC_IDS = new Set(PCS.map(pc => pc.id));

module.exports = { PCS, PC_IDS };
