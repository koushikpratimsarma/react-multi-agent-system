
from langchain_core.tools import tool
from config import model


@tool
def add_numbers(a: int, b: int) -> int:
    """Add two numbers and return the result."""
    return a + b


def test_tool_calling():
    print("Testing NVIDIA Nemotron tool calling...")

    llm_with_tools = model.bind_tools([add_numbers])

    response = llm_with_tools.invoke(
        "Use the add_numbers tool to calculate 25 + 75."
    )

    print("\nTool calls:")
    print(response.tool_calls)

    if response.tool_calls:
        print("\nSUCCESS: Model supports tool calling!")
    else:
        print("\nWARNING: No tool call was generated.")


if __name__ == "__main__":
    test_tool_calling()
