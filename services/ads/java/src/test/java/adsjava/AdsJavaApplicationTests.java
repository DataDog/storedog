package adsjava;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.SpringBootTest.WebEnvironment;

@SpringBootTest(webEnvironment = WebEnvironment.RANDOM_PORT)
class AdsJavaApplicationTests {

	@Value("${local.server.port}")
	private int port;

	@Test
	void contextLoads() {
	}

	@ParameterizedTest
	@CsvSource({"X-Throw-Error, X-Error-Rate", "x-throw-error, x-error-rate"})
	void throwsRegardlessOfHeaderCase(String throwHeader, String rateHeader) throws Exception {
		assertEquals(500, statusOfAds(throwHeader, "true", rateHeader, "1"));
	}

	@ParameterizedTest
	@ValueSource(strings = {"", "not-a-number"})
	void unparseableRateFallsBackToAlwaysThrowing(String rate) throws Exception {
		assertEquals(500, statusOfAds("X-Throw-Error", "true", "X-Error-Rate", rate));
	}

	@ParameterizedTest
	@ValueSource(strings = {"", "not-a-number"})
	void unparseableRateIsHarmlessWhenNotThrowing(String rate) throws Exception {
		assertEquals(200, statusOfAds("X-Throw-Error", "false", "X-Error-Rate", rate));
	}

	private int statusOfAds(String throwHeader, String throwValue, String rateHeader, String rate)
			throws IOException, InterruptedException {
		HttpRequest request = HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/ads"))
			.header(throwHeader, throwValue)
			.header(rateHeader, rate)
			.build();
		return HttpClient.newBuilder()
			.version(HttpClient.Version.HTTP_1_1)
			.build()
			.send(request, HttpResponse.BodyHandlers.discarding())
			.statusCode();
	}
}
