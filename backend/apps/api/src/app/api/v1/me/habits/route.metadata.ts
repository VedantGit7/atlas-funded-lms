import {
  readMyTradingToolsMetadata,
  writeMyTradingToolsMetadata,
} from "../../../../../server/trading-tools/trading-tools.route-metadata";

export const routeMetadata = {
  GET: readMyTradingToolsMetadata,
  POST: writeMyTradingToolsMetadata,
};
