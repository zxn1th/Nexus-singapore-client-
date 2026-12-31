import { productProfile } from "../product-profile";

const products: Record<string, [string, string, string, string]> = {
  core: ["Nexus Workforce", "Customer Reply Helper", "Resolve a customer enquiry", "Check the customer's last request and agree on a next step."],
  property: ["Nexus Property", "Viewing coordinator", "Arrange a property viewing", "Confirm the listing and viewing window before offering a slot."],
  "site-safety": ["Nexus Site Safety", "Corrective action coordinator", "Follow up on a site inspection", "Ask for the responsible supervisor and evidence. Never certify a site as safe."],
  commerce: ["Nexus Commerce", "Order support", "Resolve an order enquiry", "Confirm the order reference and stock before promising delivery."],
  "interior-design": ["Nexus Interiors", "Design coordinator", "Review a design revision", "Confirm dimensions, selections and the approved design version."],
  renovation: ["Nexus Renovation", "Project coordinator", "Confirm a site change", "Confirm the scope and written approval before discussing extra work."],
  "car-workshop": ["Nexus Workshop", "Service advisor", "Confirm a repair estimate", "Confirm the vehicle, diagnosis and quoted work before requesting approval."],
  "car-dealer": ["Nexus Motors", "Sales coordinator", "Arrange a test drive", "Check vehicle availability and the requested test drive date."],
  insurance: ["Nexus Insurance", "Renewal coordinator", "Review a renewal request", "Ask which policy is up for renewal. Never promise coverage or advise on suitability."],
  barber: ["Nexus Barber", "Appointment coordinator", "Arrange a haircut", "Confirm the service and barber before offering a time."],
};

export function customerProduct(profile = productProfile()) {
  const [brand, assistant, example, responsibility] = products[profile] ?? products.core;
  const speciality = profile === "property" ? "real-estate" : profile === "site-safety" ? "safety"
    : profile === "commerce" ? "product-finder" : products[profile] && profile !== "core" ? "packs" : null;
  return { profile, brand, assistant, example, responsibility, speciality };
}

// The registry supplies the implementations and the permission policy stays in the gateway.
export const channels = {
  google_gmail: { label: "Gmail", tools: ["gmail.search_messages", "gmail.get_message", "gmail.list_threads", "gmail.create_draft", "gmail.send_message", "gmail.list_labels"] },
  google_drive: { label: "Drive", tools: ["drive.search_files", "drive.list_files", "drive.get_file_metadata", "drive.read_supported_file"] },
  google_calendar: { label: "Calendar", tools: ["calendar.list_events", "calendar.get_event", "calendar.find_free_time", "calendar.create_event", "calendar.delete_event"] },
  whatsapp_business: { label: "WhatsApp Business", tools: ["whatsapp.get_phone_number", "whatsapp.send_template", "whatsapp.send_message"] },
} as const;
export type Channel = keyof typeof channels;
