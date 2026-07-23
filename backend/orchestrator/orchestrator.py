from backend.workflows.booking_workflow import BookingWorkflow


class Orchestrator:

    def __init__(self):
        self.workflow = BookingWorkflow()

    async def process_message(
        self,
        session_id: str,
        user_message: str
    ):
        return await self.workflow.run(
            session_id=session_id,
            user_message=user_message
        )


orchestrator = Orchestrator()