"use server";

import { createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "./auth-actions"; // Import getCurrentUser

// Helper function for basic HTML sanitization
function sanitizeHtml(input: string): string {
  // This is a very basic sanitization. For production, consider a dedicated library like 'dompurify'.
  return input.replace(/<[^>]*>?/gm, '');
}

// CREATE POLL
export async function createPoll(formData: FormData) {
  const supabase = await createClient();

  const question = sanitizeHtml(formData.get("question") as string); // Sanitize
  const options = (formData.getAll("options") as string[])
    .filter(Boolean)
    .map(option => sanitizeHtml(option)); // Sanitize each option

  if (!question || options.length < 2) {
    return { error: "Please provide a question and at least two options." };
  }

  // Get user from session
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();
  if (userError) {
    return { error: userError.message };
  }
  if (!user) {
    return { error: "You must be logged in to create a poll." };
  }

  const { error } = await supabase.from("polls").insert([
    {
      user_id: user.id,
      question,
      options,
    },
  ]);

  if (error) {
    return { error: error.message };
  }

  revalidatePath("/polls");
  return { error: null };
}

// GET USER POLLS
export async function getUserPolls() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { polls: [], error: "Not authenticated" };

  const { data, error } = await supabase
    .from("polls")
    .select("*")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });

  if (error) return { polls: [], error: error.message };
  return { polls: data ?? [], error: null };
}

// GET POLL BY ID
export async function getPollById(id: string) {
  const supabase = await createClient();
  const user = await getCurrentUser(); // Get current user

  const { data: poll, error } = await supabase
    .from("polls")
    .select("*")
    .eq("id", id)
    .single();

  if (error) return { poll: null, error: error.message };
  if (!poll) return { poll: null, error: "Poll not found." };

  // Authorization check: Only owner can view for now.
  // A more complex logic could allow public polls or shared polls.
  if (!user || poll.user_id !== user.id) {
    return { poll: null, error: "Unauthorized access to poll." };
  }

  return { poll, error: null };
}

// SUBMIT VOTE
export async function submitVote(pollId: string, optionIndex: number) {
  const supabase = await createClient();
  const user = await getCurrentUser(); // Get current user

  // Fetch the poll to validate optionIndex
  const { data: poll, error: pollError } = await supabase
    .from("polls")
    .select("options")
    .eq("id", pollId)
    .single();

  if (pollError || !poll) {
    return { error: "Poll not found or an error occurred." };
  }

  // Validate optionIndex
  if (optionIndex < 0 || optionIndex >= poll.options.length) {
    return { error: "Invalid option selected." };
  }

  // If user is logged in, check for duplicate votes
  if (user) {
    const { data: existingVote, error: voteError } = await supabase
      .from("votes")
      .select("id")
      .eq("poll_id", pollId)
      .eq("user_id", user.id)
      .single();

    if (existingVote) {
      return { error: "You have already voted on this poll." };
    }
    if (voteError && voteError.code !== 'PGRST116') { // PGRST116 means no rows found
        return { error: voteError.message };
    }
  }

  // If anonymous voting is allowed, consider additional safeguards like IP-based rate limiting or CAPTCHA
  // to prevent manipulation. This is outside the scope of this direct code fix.

  const { error } = await supabase.from("votes").insert([
    {
      poll_id: pollId,
      user_id: user?.id ?? null, // Still allow anonymous if user is null
      option_index: optionIndex,
    },
  ]);

  if (error) return { error: error.message };
  return { error: null };
}

// DELETE POLL
export async function deletePoll(id: string) {
  const supabase = await createClient();
  const user = await getCurrentUser(); // Get current user

  if (!user) {
    return { error: "You must be logged in to delete a poll." };
  }

  // First, get the poll to check ownership
  const { data: poll, error: fetchError } = await supabase
    .from("polls")
    .select("user_id")
    .eq("id", id)
    .single();

  if (fetchError || !poll) {
    return { error: "Poll not found or an error occurred." };
  }

  // Authorization check: Only owner can delete
  if (poll.user_id !== user.id) {
    return { error: "Unauthorized to delete this poll." };
  }

  const { error } = await supabase.from("polls").delete().eq("id", id);
  if (error) return { error: error.message };
  revalidatePath("/polls");
  return { error: null };
}

// UPDATE POLL
export async function updatePoll(pollId: string, formData: FormData) {
  const supabase = await createClient();

  const question = sanitizeHtml(formData.get("question") as string); // Sanitize
  const options = (formData.getAll("options") as string[])
    .filter(Boolean)
    .map(option => sanitizeHtml(option)); // Sanitize each option

  if (!question || options.length < 2) {
    return { error: "Please provide a question and at least two options." };
  }

  // Get user from session
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();
  if (userError) {
    return { error: userError.message };
  }
  if (!user) {
    return { error: "You must be logged in to update a poll." };
  }

  // Only allow updating polls owned by the user
  const { error } = await supabase
    .from("polls")
    .update({ question, options })
    .eq("id", pollId)
    .eq("user_id", user.id);

  if (error) {
    return { error: error.message };
  }

  return { error: null };
}
