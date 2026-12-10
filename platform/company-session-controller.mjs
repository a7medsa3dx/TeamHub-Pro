/**
 * In-memory company session controller for the TEAMHUB frontend.
 *
 * Keeps the active company in memory only. It never trusts local storage for
 * identity, role, or membership and always resolves selections through the
 * authenticated company-context Edge Function.
 */
import { requestCompanyContext } from "./company-session.mjs";

const freeze = value => Object.freeze(value);

function snapshot(state) {
  return freeze({
    status: state.status,
    active: state.active,
    companies: state.companies,
    reason: state.reason,
    error: state.error
  });
}

export function createCompanySessionController({ invoke, onChange = () => {} } = {}) {
  if (typeof invoke !== "function") throw new TypeError("invoke must be a function");
  if (typeof onChange !== "function") throw new TypeError("onChange must be a function");

  let revision = 0;
  let disposed = false;
  let state = {
    status: "idle",
    active: null,
    companies: freeze([]),
    reason: null,
    error: null
  };

  const publish = () => {
    const current = snapshot(state);
    onChange(current);
    return current;
  };

  const setState = next => {
    state = { ...state, ...next };
    return publish();
  };

  async function resolve(companyId = null) {
    if (disposed) return snapshot(state);
    const requestRevision = ++revision;
    setState({ status: "loading", active: null, reason: null, error: null });

    try {
      const result = await requestCompanyContext(invoke, companyId);
      if (disposed || requestRevision !== revision) return snapshot(state);

      if (result.ok) {
        return setState({
          status: "ready",
          active: result,
          companies: result.available_companies,
          reason: null,
          error: null
        });
      }

      if (result.reason === "company_selection_required") {
        return setState({
          status: "selection_required",
          active: null,
          companies: result.companies,
          reason: result.reason,
          error: null
        });
      }

      return setState({
        status: "error",
        active: null,
        companies: freeze([]),
        reason: result.reason || "company_context_unavailable",
        error: result.error || null
      });
    } catch (error) {
      if (disposed || requestRevision !== revision) return snapshot(state);
      return setState({
        status: "error",
        active: null,
        companies: freeze([]),
        reason: "company_context_request_failed",
        error
      });
    }
  }

  return Object.freeze({
    getSnapshot: () => snapshot(state),
    load: () => resolve(null),
    selectCompany: companyId => {
      if (typeof companyId !== "string" || !companyId.trim()) {
        return Promise.reject(new TypeError("companyId must be a non-empty string"));
      }
      // A selection is accepted only if the server previously offered it.
      // Invalidate pending resolutions even for a rejected selection so an
      // older response cannot silently replace the latest user decision.
      if (!state.companies.some(company => company.id === companyId)) {
        revision++;
        return Promise.resolve(setState({
          status: "error",
          active: null,
          reason: "company_not_available",
          error: null
        }));
      }
      return resolve(companyId);
    },
    reset: () => {
      revision++;
      return setState({
        status: "idle",
        active: null,
        companies: freeze([]),
        reason: null,
        error: null
      });
    },
    dispose: () => {
      disposed = true;
      revision++;
    }
  });
}
