export interface ListView {
  id: string;
  name: string;
  people: number;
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
  createdAt: Date;
}
