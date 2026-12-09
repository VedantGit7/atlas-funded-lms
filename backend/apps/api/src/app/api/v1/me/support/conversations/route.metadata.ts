import {
  listMySupportMetadata,
  writeMySupportMetadata,
} from "../../../../../../server/support/support.route-metadata";

export const routeMetadata = {
  GET: listMySupportMetadata,
  POST: writeMySupportMetadata,
};
