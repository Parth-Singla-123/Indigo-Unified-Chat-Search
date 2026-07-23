import backend.agents.booking.agent


class BookingWorkflow:

    def __init__(self):
        print("BookingWorkflow initialized")
        self.booking_agent = backend.agents.booking.agent.BookingAgent()

    async def run(
        self,
        session_id: str,
        user_message: str
    ):

        print("BookingWorkflow run called")

        return await self.booking_agent.handle(
            session_id=session_id,
            query=user_message
        )