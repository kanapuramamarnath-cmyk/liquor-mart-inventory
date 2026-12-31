package com.liquormart.api;

import java.math.BigDecimal;
import java.util.Map;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/calculations")
public class CalculationController {
  public record StockInput(int openingCases, int openingLoose, int receivedCases,
      int receivedLoose, int closingCases, int closingLoose, int bottlesPerCase,
      BigDecimal mrpPerBottle) {}

  @PostMapping("/daily-product")
  public Map<String, Object> calculate(@RequestBody StockInput in) {
    if (in.bottlesPerCase() <= 0 || in.openingCases() < 0 || in.openingLoose() < 0
        || in.receivedCases() < 0 || in.receivedLoose() < 0
        || in.closingCases() < 0 || in.closingLoose() < 0
        || in.mrpPerBottle().signum() < 0) {
      throw new IllegalArgumentException("Quantities and MRP must be non-negative; TYP must be positive.");
    }
    int opening = in.openingCases() * in.bottlesPerCase() + in.openingLoose();
    int received = in.receivedCases() * in.bottlesPerCase() + in.receivedLoose();
    int closing = in.closingCases() * in.bottlesPerCase() + in.closingLoose();
    int sold = opening + received - closing;
    if (sold < 0) throw new IllegalArgumentException("Closing stock exceeds opening plus received stock.");
    BigDecimal sales = in.mrpPerBottle().multiply(BigDecimal.valueOf(sold));
    BigDecimal cb = in.mrpPerBottle().multiply(BigDecimal.valueOf(closing));
    return Map.of("openingBottles", opening, "receivedBottles", received,
      "availableBottles", opening + received, "closingBottles", closing,
      "salesBottles", sold, "salesValue", sales, "closingBalance", cb);
  }
}
