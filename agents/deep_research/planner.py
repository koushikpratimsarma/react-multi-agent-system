
import re
from pydantic import BaseModel, Field, field_validator
from config import model

class ResearchPlan(BaseModel):
    """Structured research plan generated from a user's query."""

    research_topic: str = Field(
        description="The main topic being investigated."
    )

    objective: str = Field(
        description="What the research investigation aims to achieve."
    )

    research_questions: list[str] = Field(
        description="Specific questions that must be investigated.",
        min_length=3,
        max_length=20,
    )

    @field_validator("research_questions", mode="before")
    @classmethod
    def clean_questions(cls, value):
        if not isinstance(value, list):
            return value
        return [re.sub(r"^\s*(?:\d+\s*(?:\\?\.\s*|[):]\s*))+", "", q).strip() if isinstance(q, str) else q for q in value]


async def generate_research_plan(query: str) -> ResearchPlan:
    """Generate a structured research plan from a user query."""

    planner_prompt = """
    You are an expert research planner.

    Analyze the user's research request and create a structured
    research plan.

    Instructions:
    1. Identify the main research topic.
    2. Understand the user's research objective.
    3. Decompose the request into 3-8 specific research questions.
    4. Ensure the questions cover distinct research dimensions.
    5. Avoid duplicate or overly broad questions.
    6. Do not answer the research questions.
       Only create the research plan.
    """

    structured_model = model.with_structured_output(ResearchPlan)

    result = await structured_model.ainvoke([
        {"role": "system", "content": planner_prompt},
        {"role": "user", "content": query},
    ])

    return result

