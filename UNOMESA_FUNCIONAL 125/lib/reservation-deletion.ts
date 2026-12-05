import type { SupabaseClient } from "@supabase/supabase-js";

export type DeletionDetails = { name: string; reason: string };

export async function deleteReservations(
  client: SupabaseClient, restaurantId: string, ids: string[], details: DeletionDetails, permanent = false,
) {
  const { error } = await client.rpc("v2_delete_reservations_with_reason", {
    p_restaurant: restaurantId,
    p_ids: ids,
    p_name: details.name.trim(),
    p_reason: details.reason.trim(),
    p_permanent: permanent,
  });
  if (error) throw error;
}
