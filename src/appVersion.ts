import packageJson from "../package.json";

/** Package identity shared by the UI and app-server handshake. */
export const APP_NAME = packageJson.name;
export const APP_VERSION = packageJson.version;
