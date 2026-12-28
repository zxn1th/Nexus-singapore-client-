import { CONNECTOR_DOCS, type ConnectorDocumentation } from "./docs/connector-docs";

type ConnectionField = ConnectorDocumentation["credentialFields"][number] & {
  config?: boolean;
};

const API_KEY: ConnectionField = {
  fieldKey: "apiKey",
  label: "API token",
  placeholder: "Paste an access token",
  secret: true,
  helpText: "Create a token in the provider’s settings.",
};

export function connectionFields(key: string, oauth: boolean): ConnectionField[] {
  if (oauth) {
    const accessToken = { ...API_KEY, fieldKey: "accessToken", label: "Access token" };
    return key === "xero" ? [accessToken, {
      fieldKey: "tenantId",
      label: "Tenant ID",
      helpText: "Leave this blank to use the first organization linked to the token.",
      placeholder: "Xero organization ID",
      config: true,
      optional: true,
    }] : [accessToken];
  }

  const fields = CONNECTOR_DOCS[key]?.credentialFields.filter(
    (field) => field.fieldKey !== "fromNumber"
  );
  return fields?.length ? fields.map((field) => ({
    ...field,
    config: !field.secret,
    optional: field.optional || field.fieldKey === "defaultChatId",
  })) : [API_KEY];
}
