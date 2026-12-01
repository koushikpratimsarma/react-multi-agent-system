
import asyncio
import selectors
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.types import Command

from agents.deep_research.workflow import (
    create_deep_research_workflow,
)


async def main():

    checkpointer = InMemorySaver()

    workflow = create_deep_research_workflow(checkpointer)

    config = {
        "configurable": {
            "thread_id": "deep-research-approval-test-001"
        }
    }

    # STEP 1: Start workflow
    result = await workflow.ainvoke(
        {
            "query": "Compare LangGraph, CrewAI, and AutoGen for enterprise production use.",
            "plan": None,
            "approved_plan": None,
            "research_findings": [],
            "final_report": None,
            "status": "pending",
        },
        config=config,
    )

    print("\nGENERATED PLAN")
    print("=" * 50)
    print(result["plan"])
    print("\nWORKFLOW STATUS:", result["status"])

    # STEP 2: Approve the research plan
    approved_plan = result["plan"].copy()

    result = await workflow.ainvoke(
        Command(
            resume={
                "approved": True,
                "plan": approved_plan,
            }
        ),
        config=config,
    )

    print("\nAPPROVAL RESULT")
    print("=" * 50)
    print("Status:", result["status"])

    print("\nFINAL RESEARCH REPORT")
    print("=" * 70)
    print(result["final_report"])

    print("\nFINAL WORKFLOW STATUS:", result["status"])


if __name__ == "__main__":
    asyncio.run(
        main(),
        loop_factory=lambda: asyncio.SelectorEventLoop(
            selectors.SelectSelector()
        ),
    )