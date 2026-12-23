export type Json = string | number | boolean | null | Json[] | { [key: string]: Json | undefined };

export type TabName = "profile" | "calculator" | "roster" | "hive" | "schedule" | "records";
export type AllianceRole = "member" | "council" | "admin";
