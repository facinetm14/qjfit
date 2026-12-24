import type { Container } from "inversify";
import type { AppConfig } from "../../config.js";
import {
  WttjRssConnector,
  type WttjRssConnectorOptions,
} from "@fetch-runs/infrastructure/adapters/output/connectors/wttj-rss/wttj-rss.connector.js";
import { TYPES } from "../types.js";

export function bindConnectors(container: Container, config: AppConfig): void {
  // Only an explicitly configured RSS feed is eligible; no default upstream.
  if (!config.WTTJ_RSS_ENABLED || !config.WTTJ_RSS_FEED_URL) return;
  container.bind<WttjRssConnectorOptions>(TYPES.WttjRssConnectorOptions)
    .toConstantValue({ feedUrl: config.WTTJ_RSS_FEED_URL });
  container.bind(TYPES.FetchSource).to(WttjRssConnector).inSingletonScope();
}
