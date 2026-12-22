import { GitHubBackend } from "decap-cms-backend-github";
import { NetlifyAuthenticator } from "decap-cms-lib-auth";
import { DecapAdapter } from "./decap-adapter.js";

export function createDecap(config) {
  if (
    config.backend.name !== "github" ||
    config.backend.open_authoring ||
    config.publish_mode === "editorial_workflow"
  )
    throw new Error("이 화면은 GitHub 직접 발행 컬렉션을 사용합니다.");
  return new DecapAdapter({
    config,
    backend: new GitHubBackend(config),
    authenticator: new NetlifyAuthenticator({
      base_url: config.backend.base_url,
      auth_endpoint: config.backend.auth_endpoint,
      site_id: config.backend.site_domain || location.hostname,
    }),
    storage: localStorage,
  });
}
