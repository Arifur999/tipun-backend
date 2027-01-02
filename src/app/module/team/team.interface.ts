export interface TeamView {
  /** Everyone but the owner */
  members: { id: string; name: string; phone: string; maySend: boolean; joinedAt: Date }[];
  /** Who has a link and did not use it yet */
  invites: { id: string; name: string; phone: string; maySend: boolean; endsAt: Date }[];
  /** How many people fit in, invites included */
  max: number;
}

/** What someone sees who opened the link in the SMS */
export interface InviteView {
  business: string;
  name: string;
  /** For example 017•••••678 */
  phone: string;
}
