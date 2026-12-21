export type NewMemberInput = {
  name: string;
  email: string;
  password: string;
  role: "superadmin" | "owner" | "staff";
};
