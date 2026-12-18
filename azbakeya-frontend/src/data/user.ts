import type { BookLanguage, SellerType } from "./types";

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  phone: string;
  whatsapp: string;
  governorate: string;
  district: string;
  bio: string;
  sellerType: SellerType;
  role: "seller" | "admin";
  photoTone: "coral" | "slate" | "sage" | "lavender";
}

/** The signed-in seller this demo app opens as. */
export const DEMO_USER: UserProfile = {
  id: "s1",
  name: "Nour Abdelrahman",
  email: "nour@example.com",
  phone: "+20 100 000 0001",
  whatsapp: "+20 100 000 0001",
  governorate: "Cairo",
  district: "Nasr City",
  bio: "Computer engineering student clearing out three years of shelf space.",
  sellerType: "Individual",
  role: "seller",
  photoTone: "lavender",
};

export const LANGUAGES: BookLanguage[] = [
  "English",
  "Arabic",
  "French",
  "German",
];
