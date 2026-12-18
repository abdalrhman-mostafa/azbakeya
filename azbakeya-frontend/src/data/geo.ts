export interface Governorate {
  name: string;
  districts: string[];
}

export const GOVERNORATES: Governorate[] = [
  {
    name: "Cairo",
    districts: [
      "Downtown",
      "Nasr City",
      "Heliopolis",
      "Maadi",
      "Zamalek",
      "New Cairo",
      "Shoubra",
    ],
  },
  {
    name: "Giza",
    districts: [
      "Dokki",
      "Mohandessin",
      "Haram",
      "Sheikh Zayed",
      "6th of October",
      "Faisal",
    ],
  },
  {
    name: "Alexandria",
    districts: ["Sidi Gaber", "Smouha", "Miami", "El Raml", "Bolkly"],
  },
  {
    name: "Dakahlia",
    districts: ["Mansoura", "Mit Ghamr", "Talkha"],
  },
  {
    name: "Sharqia",
    districts: ["Zagazig", "10th of Ramadan", "Bilbeis"],
  },
  {
    name: "Qalyubia",
    districts: ["Banha", "Shubra El Kheima", "Qalyub"],
  },
  {
    name: "Gharbia",
    districts: ["Tanta", "El Mahalla El Kubra", "Kafr El Zayat"],
  },
  {
    name: "Menoufia",
    districts: ["Shibin El Kom", "Menouf", "Ashmoun"],
  },
  {
    name: "Beheira",
    districts: ["Damanhour", "Kafr El Dawwar", "Rashid"],
  },
  {
    name: "Assiut",
    districts: ["Assiut City", "Abnoub", "Dairut"],
  },
  {
    name: "Minya",
    districts: ["Minya City", "Mallawi", "Samalut"],
  },
  {
    name: "Sohag",
    districts: ["Sohag City", "Girga", "Tahta"],
  },
  {
    name: "Qena",
    districts: ["Qena City", "Nag Hammadi", "Qift"],
  },
  {
    name: "Aswan",
    districts: ["Aswan City", "Kom Ombo", "Edfu"],
  },
  {
    name: "Luxor",
    districts: ["Luxor City", "Esna", "Armant"],
  },
  {
    name: "Port Said",
    districts: ["El Manakh", "El Sharq", "El Zohour"],
  },
  {
    name: "Suez",
    districts: ["Suez City", "Arbaeen", "Ataqah"],
  },
  {
    name: "Ismailia",
    districts: ["Ismailia City", "Fayed", "Qantara"],
  },
  {
    name: "Red Sea",
    districts: ["Hurghada", "Safaga", "Marsa Alam"],
  },
  {
    name: "Matrouh",
    districts: ["Marsa Matrouh", "El Alamein", "Siwa"],
  },
];

export const GOVERNORATE_NAMES = GOVERNORATES.map((g) => g.name);

export function districtsOf(governorate: string | undefined): string[] {
  if (!governorate) return [];
  return GOVERNORATES.find((g) => g.name === governorate)?.districts ?? [];
}
