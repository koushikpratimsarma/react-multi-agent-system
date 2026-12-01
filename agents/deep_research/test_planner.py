
import asyncio
from agents.deep_research.planner import generate_research_plan


async def main():
    query = (
        "Compare LangGraph, CrewAI, and AutoGen "
        "for enterprise production use."
    )

    plan = await generate_research_plan(query)

    print("\nRESEARCH PLAN")
    print("=" * 50)

    print("\nTopic:", plan.research_topic)
    print("\nObjective:", plan.objective)

    print("\nResearch Questions:")

    for index, question in enumerate(plan.research_questions, 1):
        print(f"{index}. {question}")


if __name__ == "__main__":
    asyncio.run(main())
