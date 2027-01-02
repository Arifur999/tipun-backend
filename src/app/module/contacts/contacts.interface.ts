export interface ListView {
  id: string;
  name: string;
  people: number;
  /** When the last campaign with it started, or will start */
  usedAt: Date | null;
  createdAt: Date;
}

export interface SavedList {
  id: string;
  people: number;
  /** Left out because the number was already in the file */
  repeated: number;
  /** Left out because it is not a Bangladeshi mobile number */
  wrong: number;
}

/** What came out of adding a file to a list */
export interface AddedPeople extends Omit<SavedList, "id"> {
  /** Left out because they were in the list before */
  already: number;
}

export interface PersonView {
  id: string;
  name: string | null;
  phone: string;
  /** Asked to stop, so no campaign reaches them */
  stopped: boolean;
}

export interface StoppedView {
  id: string;
  phone: string;
  /** They pressed "stop" on the page behind a link, so only they can undo it */
  byThemself: boolean;
  createdAt: Date;
}
