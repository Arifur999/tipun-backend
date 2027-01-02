export interface Words {
  title: string;
  text: string;
}

/** What a customer reads at the top of the panel */
export interface NewsView {
  id: string;
  bn: Words;
  /** Null when there are only Bangla words */
  en: Words | null;
  createdAt: Date;
}

/** What a Super Admin sees of it */
export interface NewsDetail extends NewsView {
  /** Null while it stays until someone ends it */
  endsAt: Date | null;
  /** Null when it does not go out by mail */
  mail: { sent: number; isDone: boolean } | null;
}
