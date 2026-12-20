export const APPT_SELECT = "*, companion:profiles!appointments_companion_user_id_fkey(full_name, email)";
export const MEMBER_SELECT = "user_id, role, relationship, profiles(full_name, email, phone)";
