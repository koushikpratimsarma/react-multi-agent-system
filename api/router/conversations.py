
from fastapi import APIRouter, Depends, HTTPException

from auth.dependencies import get_current_user
from db.database import list_conversations, get_messages, verify_conversation_owner, delete_conversation

router = APIRouter(tags=["Conversations"])


@router.get("/conversations")
async def get_user_conversations(
    current_user=Depends(get_current_user),
):
    """Get conversations belonging to the authenticated user."""

    return await list_conversations(current_user.id)


@router.get("/conversations/{thread_id}")
async def get_conversation_messages(
    thread_id: str,
    current_user=Depends(get_current_user),
):
    """Retrieve messages from an owned conversation."""

    is_owner = await verify_conversation_owner(
        thread_id,
        current_user.id,
    )

    if not is_owner:
        raise HTTPException(
            status_code=404,
            detail="Conversation not found.",
        )

    messages = await get_messages(
        thread_id,
        current_user.id,
    )

    return {
        "thread_id": thread_id,
        "messages": messages,
    }


@router.delete("/conversations/{thread_id}")
async def remove_conversation(
    thread_id: str,
    current_user=Depends(get_current_user),
):
    """Delete a conversation belonging to the authenticated user."""

    deleted = await delete_conversation(
        thread_id,
        current_user.id,
    )

    if not deleted:
        raise HTTPException(
            status_code=404,
            detail="Conversation not found.",
        )

    return {
        "message": "Conversation deleted successfully.",
        "thread_id": thread_id,
    }

