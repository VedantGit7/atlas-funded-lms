import {
  adminReadCompetitionsMetadata,
  adminWriteCompetitionsMetadata,
} from "../../../../../server/trading-competitions/trading-competitions.route-metadata";

export const routeMetadata = {
  GET: adminReadCompetitionsMetadata,
  PUT: adminWriteCompetitionsMetadata,
};
