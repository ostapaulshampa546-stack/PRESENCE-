// Les 26 provinces de la République démocratique du Congo (Constitution de 2006, découpage de 2015),
// avec leur chef-lieu en premier puis d'autres villes et localités importantes.
// Le fuseau horaire suit la province : l'ouest est à UTC+1 (Africa/Kinshasa), l'est à UTC+2 (Africa/Lubumbashi).
export type Province = { name: string; capital: string; cities: string[]; timezone: 'Africa/Kinshasa' | 'Africa/Lubumbashi' }

const W = 'Africa/Kinshasa' as const
const E = 'Africa/Lubumbashi' as const

export const RDC_PROVINCES: Province[] = [
  { name: 'Bas-Uele', capital: 'Buta', cities: ['Buta', 'Aketi', 'Bondo', 'Poko', 'Bambesa', 'Ango'], timezone: E },
  { name: 'Équateur', capital: 'Mbandaka', cities: ['Mbandaka', 'Bikoro', 'Basankusu', 'Bolomba', 'Ingende', 'Lukolela', 'Bomongo', 'Makanza'], timezone: W },
  { name: 'Haut-Katanga', capital: 'Lubumbashi', cities: ['Lubumbashi', 'Likasi', 'Kipushi', 'Kasumbalesa', 'Kambove', 'Kasenga', 'Pweto', 'Sakania', 'Mitwaba'], timezone: E },
  { name: 'Haut-Lomami', capital: 'Kamina', cities: ['Kamina', 'Kabongo', 'Bukama', 'Malemba-Nkulu', 'Kaniama'], timezone: E },
  { name: 'Haut-Uele', capital: 'Isiro', cities: ['Isiro', 'Watsa', 'Durba', 'Dungu', 'Faradje', 'Niangara', 'Rungu', 'Wamba'], timezone: E },
  { name: 'Ituri', capital: 'Bunia', cities: ['Bunia', 'Aru', 'Mahagi', 'Mongbwalu', 'Djugu', 'Irumu', 'Mambasa', 'Komanda'], timezone: E },
  { name: 'Kasaï', capital: 'Tshikapa', cities: ['Tshikapa', 'Ilebo', 'Mweka', 'Luebo', 'Dekese', 'Kamonia'], timezone: E },
  { name: 'Kasaï-Central', capital: 'Kananga', cities: ['Kananga', 'Demba', 'Dimbelenge', 'Kazumba', 'Luiza', 'Dibaya', 'Tshimbulu'], timezone: E },
  { name: 'Kasaï-Oriental', capital: 'Mbuji-Mayi', cities: ['Mbuji-Mayi', 'Tshilenge', 'Kabeya-Kamwanga', 'Katanda', 'Lupatapata', 'Miabi'], timezone: E },
  { name: 'Kinshasa', capital: 'Kinshasa', cities: ['Kinshasa', 'Gombe', 'Limete', 'Ngaliema', 'Lingwala', 'Kintambo', 'Barumbu', 'Kinshasa (commune)', 'Kasa-Vubu', 'Kalamu', 'Bandalungwa', 'Bumbu', 'Selembao', 'Makala', 'Ngiri-Ngiri', 'Lemba', 'Matete', 'Ngaba', 'Mont-Ngafula', 'Kisenso', 'Kimbanseke', 'Masina', 'Ndjili', 'Nsele', 'Maluku', 'Kingabwa'], timezone: W },
  { name: 'Kongo-Central', capital: 'Matadi', cities: ['Matadi', 'Boma', 'Mbanza-Ngungu', 'Muanda', 'Kasangulu', 'Kimpese', 'Inkisi', 'Tshela', 'Lukula', 'Songololo', 'Luozi', 'Kisantu', 'Madimba'], timezone: W },
  { name: 'Kwango', capital: 'Kenge', cities: ['Kenge', 'Kasongo-Lunda', 'Feshi', 'Kahemba', 'Popokabaka'], timezone: W },
  { name: 'Kwilu', capital: 'Bandundu', cities: ['Bandundu', 'Kikwit', 'Idiofa', 'Bulungu', 'Gungu', 'Masi-Manimba', 'Bagata'], timezone: W },
  { name: 'Lomami', capital: 'Kabinda', cities: ['Kabinda', 'Mwene-Ditu', 'Ngandajika', 'Lubao', 'Kamiji', 'Luilu'], timezone: E },
  { name: 'Lualaba', capital: 'Kolwezi', cities: ['Kolwezi', 'Fungurume', 'Dilolo', 'Kasaji', 'Mutshatsha', 'Lubudi', 'Kapanga', 'Sandoa'], timezone: E },
  { name: 'Mai-Ndombe', capital: 'Inongo', cities: ['Inongo', 'Nioki', 'Kutu', 'Bolobo', 'Mushie', 'Kwamouth', 'Oshwe', 'Kiri'], timezone: W },
  { name: 'Maniema', capital: 'Kindu', cities: ['Kindu', 'Kasongo', 'Kibombo', 'Kalima', 'Punia', 'Lubutu', 'Kailo', 'Pangi', 'Kabambare'], timezone: E },
  { name: 'Mongala', capital: 'Lisala', cities: ['Lisala', 'Bumba', 'Bongandanga', 'Binga'], timezone: W },
  { name: 'Nord-Kivu', capital: 'Goma', cities: ['Goma', 'Butembo', 'Beni', 'Rutshuru', 'Masisi', 'Walikale', 'Lubero', 'Oicha', 'Kiwanja', 'Sake'], timezone: E },
  { name: 'Nord-Ubangi', capital: 'Gbadolite', cities: ['Gbadolite', 'Mobayi-Mbongo', 'Businga', 'Yakoma', 'Bosobolo'], timezone: W },
  { name: 'Sankuru', capital: 'Lusambo', cities: ['Lusambo', 'Lodja', 'Lubefu', 'Katako-Kombe', 'Kole', 'Lomela', 'Tshumbe'], timezone: E },
  { name: 'Sud-Kivu', capital: 'Bukavu', cities: ['Bukavu', 'Uvira', 'Kamituga', 'Baraka', 'Kavumu', 'Walungu', 'Kabare', 'Shabunda', 'Fizi', 'Mwenga', 'Kalehe', 'Idjwi'], timezone: E },
  { name: 'Sud-Ubangi', capital: 'Gemena', cities: ['Gemena', 'Zongo', 'Libenge', 'Budjala', 'Kungu'], timezone: W },
  { name: 'Tanganyika', capital: 'Kalemie', cities: ['Kalemie', 'Moba', 'Manono', 'Kongolo', 'Nyunzu', 'Kabalo'], timezone: E },
  { name: 'Tshopo', capital: 'Kisangani', cities: ['Kisangani', 'Isangi', 'Yangambi', 'Banalia', 'Bafwasende', 'Opala', 'Ubundu', 'Basoko', 'Yahuma'], timezone: E },
  { name: 'Tshuapa', capital: 'Boende', cities: ['Boende', 'Ikela', 'Befale', 'Bokungu', 'Djolu', 'Monkoto'], timezone: W },
]

export const provinceByName = (name?: string | null) => RDC_PROVINCES.find((p) => p.name === name)

/** « Ville, Province » ou ce qui est connu. */
export function placeLabel(o: { city?: string | null; province?: string | null }) {
  if (o.city && o.province && o.city !== o.province) return `${o.city}, ${o.province}`
  return o.city || o.province || ''
}
