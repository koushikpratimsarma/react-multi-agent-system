
from typing import TypedDict, Any
from config import model
import json
from langgraph.config import get_stream_writer
from langgraph.graph import StateGraph, START, END
from langgraph.types import interrupt, Command
from agents.deep_research.agent import deep_research_agent
from agents.deep_research.planner import (
    ResearchPlan,
    generate_research_plan,
)


class DeepResearchState(TypedDict):
    query: str
    plan: dict | None
    approved_plan: dict | None
    research_findings: list[dict]
    final_report: str | None
    status: str

async def planning_node(
    state: DeepResearchState,
) -> dict:
    """Generate a structured research plan."""

    plan = await generate_research_plan(
        state["query"]
    )

    return {
        "plan": plan.model_dump(),
        "status": "awaiting_approval",
    }

def approval_node(
    state: DeepResearchState,
) -> dict:
    """Pause execution until the user approves or rejects the plan."""

    user_response = interrupt({
        "type": "research_plan_approval",
        "message": "Please review the research plan.",
        "plan": state["plan"],
    })

    if not isinstance(user_response, dict):
        raise ValueError("Invalid approval response.")

    # Handle rejection
    if user_response.get("approved") is False:
        return {
            "approved_plan": None,
            "status": "rejected",
        }

    if user_response.get("approved") is not True:
        raise ValueError("Invalid approval decision.")

    approved_plan = user_response.get("plan")

    if not isinstance(approved_plan, dict):
        raise ValueError("An approved research plan is required.")

    validated_plan = ResearchPlan.model_validate(
        approved_plan
    )

    return {
        "approved_plan": validated_plan.model_dump(),
        "status": "approved",
    }

def route_after_approval(
    state: DeepResearchState,
) -> str:

    if state["status"] == "approved":
        return "approved"

    return "rejected"

def emit_tool_events(messages, writer, active_tools):
    """Extract and stream actual tool-call lifecycle events."""

    for message in messages:

        # AI message requesting tool execution
        if getattr(message, "type", None) == "ai":

            for tool_call in getattr(message, "tool_calls", []) or []:

                tool_name = tool_call.get("name", "unknown")
                tool_input = tool_call.get("args", {})
                tool_call_id = tool_call.get("id")

                if tool_call_id:
                    active_tools[tool_call_id] = tool_name

                writer({
                    "event": "tool_started",
                    "tool_name": tool_name,
                    "tool_input": tool_input,
                    "status": "running",
                })

        # Tool execution result
        elif getattr(message, "type", None) == "tool":

            tool_name = getattr(message, "name", None)
            tool_call_id = getattr(message, "tool_call_id", None)

            if not tool_name and tool_call_id:
                tool_name = active_tools.get(tool_call_id)

            content = getattr(message, "content", "")

            if not isinstance(content, str):
                content = str(content)

            writer({
                "event": "tool_completed",
                "tool_name": tool_name or "unknown",
                "result_summary": content[:500],
                "status": "completed",
            })

            if tool_call_id:
                active_tools.pop(tool_call_id, None)



async def research_execution_node(
    state: DeepResearchState,
) -> dict:
    """Execute research and stream question/tool activity."""

    writer = get_stream_writer()

    approved_plan = state["approved_plan"]

    if not approved_plan:
        raise ValueError("No approved research plan found.")

    research_questions = approved_plan["research_questions"]
    total_questions = len(research_questions)

    findings = []

    for index, question in enumerate(research_questions, start=1):

        writer({
            "event": "research_question_started",
            "current_question": index,
            "total_questions": total_questions,
            "question": question,
            "status": "in_progress",
        })

        active_tools = {}
        answer = ""

        async for chunk in deep_research_agent.astream(
            {
                "messages": [
                    {
                        "role": "user",
                        "content": (
                            f"Research topic: {approved_plan['research_topic']}\n"
                            f"Research objective: {approved_plan['objective']}\n"
                            f"Research question: {question}\n\n"
                            "Investigate this question thoroughly. "
                            "Return evidence-based findings with source URLs."
                        ),
                    }
                ]
            },
            stream_mode=["updates", "custom"],
            version="v2",
        ):

            chunk_type = chunk.get("type")
            chunk_data = chunk.get("data")

            if chunk_type == "custom":
                writer({
                    "event": "agent_progress",
                    "data": chunk_data,
                })

            elif chunk_type == "updates":

                if not isinstance(chunk_data, dict):
                    continue

                for node_name, node_update in chunk_data.items():

                    if not isinstance(node_update, dict):
                        continue

                    messages = node_update.get("messages") or []

                    if not isinstance(messages, list):
                        continue

                    emit_tool_events(
                        messages,
                        writer,
                        active_tools,
                    )

                    # Capture final AI answer
                    for message in messages:

                        if getattr(message, "type", None) != "ai":
                            continue

                        if getattr(message, "tool_calls", None):
                            continue

                        content = getattr(message, "content", "")

                        if isinstance(content, str) and content.strip():
                            answer = content

        finding = {
            "question": question,
            "answer": answer,
        }

        findings.append(finding)

        # Stream completed question and its findings
        writer({
            "event": "research_question_completed",
            "current_question": index,
            "total_questions": total_questions,
            "question": question,
            "answer": answer,
            "status": "completed",
        })

    return {
        "research_findings": findings,
        "status": "research_completed",
    }


async def synthesis_node(
    state: DeepResearchState,
) -> dict:
    """Synthesize individual research findings into a final report."""
    writer = get_stream_writer()

    writer({
        "event": "synthesis_started",
        "message": "Generating the final research report...",
        "status": "in_progress",
    })
    approved_plan = state["approved_plan"]
    research_findings = state["research_findings"]

    if not approved_plan:
        raise ValueError("No approved research plan found.")

    if not research_findings:
        raise ValueError("No research findings available for synthesis.")

    print("\n[SYNTHESIS] Generating final research report...")
    writer({
        "event": "synthesis_completed",
        "message": "Final research report generated successfully.",
        "status": "completed",
    })
    research_material = json.dumps(
        research_findings,
        indent=2,
        ensure_ascii=False,
    )

    synthesis_prompt = """
    You are an expert research analyst and technical report writer.

    Your task is to synthesize the supplied research findings into
    one comprehensive, evidence-based research report.

    Instructions:

    1. Follow the approved research topic and objective.
    2. Address every approved research question.
    3. Combine related findings and remove repetition.
    4. Compare the frameworks objectively.
    5. Identify agreements, disagreements, and evidence gaps.
    6. Preserve relevant source URLs from the supplied findings.
    7. Never invent facts, statistics, citations, or URLs.
    8. Clearly distinguish verified evidence from limitations
       or unavailable information.
    9. Do not perform additional web searches.
    10. Use professional technical language.

    Structure the report using these sections:

    # Executive Summary

    # Research Objective and Methodology

    # Detailed Research Findings

    # Comparative Analysis

    # Advantages and Limitations

    # Recommendations

    # Research Limitations

    # References and Sources

    Make the report detailed, coherent, and useful for
    enterprise technical decision-making.
    """

    response = await model.ainvoke([
        {
            "role": "system",
            "content": synthesis_prompt,
        },
        {
            "role": "user",
            "content": (
                f"APPROVED RESEARCH PLAN:\n"
                f"{json.dumps(approved_plan, indent=2)}\n\n"
                f"RESEARCH FINDINGS:\n"
                f"{research_material}"
            ),
        },
    ])

    final_report = response.content

    if not isinstance(final_report, str) or not final_report.strip():
        raise ValueError("Report synthesis returned an empty response.")

    print("[SYNTHESIS] Final report generated successfully.")

    return {
        "final_report": final_report,
        "status": "completed",
    }

def create_deep_research_workflow(checkpointer):
    """Create the planning and approval workflow."""

    graph = StateGraph(DeepResearchState)

    # Register nodes
    graph.add_node("planning", planning_node)
    graph.add_node("approval", approval_node)
    graph.add_node("research_execution", research_execution_node)
    graph.add_node("synthesis", synthesis_node)

    # Define workflow connections
    graph.add_edge(START, "planning")
    graph.add_edge("planning", "approval")
    graph.add_conditional_edges(
        "approval",
        route_after_approval,
        {
            "approved": "research_execution",
            "rejected": END,
        },
    )
    graph.add_edge("research_execution", "synthesis")
    graph.add_edge("synthesis", END)

    # Compile with persistent checkpointing
    return graph.compile(
        checkpointer=checkpointer
    )
