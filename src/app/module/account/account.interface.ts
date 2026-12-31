export interface Device {
  id: string;
  userAgent: string | null;
  ip: string | null;
  since: Date;
  /** The one that asks */
  isThis: boolean;
}

export interface AccountView {
  passwordChangedAt: Date;
  app: {
    on: boolean;
    /** How many codes for a lost phone are not used yet */
    backupCodes: number;
  };
  devices: Device[];
  /** Other browsers that log in without a code, also ones that are logged out now */
  remembered: number;
}

/** Seen once, while the app is being set up */
export interface AppSetup {
  /** For the square code the app reads with the camera */
  url: string;
  /** The same to type in by hand */
  secret: string;
  backupCodes: string[];
}
