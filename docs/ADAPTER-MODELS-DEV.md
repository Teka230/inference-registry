# Models.dev v1 catalog import (IR-2B)

Source format: https://models.dev/api.json (legacy v1 provider-keyed catalog).
The caller explicitly obtains the document and supplies it to modelsDevAdapter.
No third-party dataset is vendored; no network request or model invocation is made.
Catalog membership is not proof of installation, access, permission, or runtime support.
An explicit model capability is a catalog claim with unknown availability, not a qualification.
Strict JSON Schema, tools actually exposed, pricing and context limits are not inferred.
Positive safe-integer `limit.context` and `limit.output` on the selected listed model become passive `contextTokens` and `outputTokens`. They are catalog claims, not measured limits.
Tests use synthetic data, not a live upstream response. The importer is not a v2 catalog adapter.
